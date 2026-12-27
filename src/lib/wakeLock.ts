/**
 * TV Keep-Awake helper for Fire TV Stick (Amazon Silk) and smart TV browsers.
 * Strategy:
 *  1. Request Screen Wake Lock API (`navigator.wakeLock.request('screen')`) when available,
 *     and automatically re-acquire on `visibilitychange`.
 *  2. Provide a tiny looping silent WAV `<audio>` element fallback for Amazon Silk / older WebViews
 *     that ignore Wake Lock or lack support.
 */

// Tiny valid 1-sample silent PCM WAV data URI (8kHz mono 8-bit)
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export type WakeLockMode = 'wakelock' | 'audio-fallback' | 'inactive';

interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?(event: string, cb: () => void): void;
}

export interface KeepAwakeController {
  enable(): Promise<WakeLockMode>;
  disable(): void;
  getMode(): WakeLockMode;
}

export function createKeepAwakeController(onChange?: (mode: WakeLockMode) => void): KeepAwakeController {
  let sentinel: WakeLockSentinelLike | null = null;
  let audioEl: HTMLAudioElement | null = null;
  let active = false;
  let mode: WakeLockMode = 'inactive';

  const setMode = (next: WakeLockMode) => {
    mode = next;
    onChange?.(next);
  };

  const tryAcquireWakeLock = async (): Promise<boolean> => {
    const nav = navigator as Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
      return false;
    }
    try {
      sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        if (active && document.visibilityState === 'visible') {
          void tryAcquireWakeLock();
        }
      });
      setMode('wakelock');
      return true;
    } catch {
      return false;
    }
  };

  const startSilentAudio = async (): Promise<boolean> => {
    try {
      if (!audioEl) {
        audioEl = new Audio(SILENT_WAV_DATA_URI);
        audioEl.loop = true;
        audioEl.volume = 0.01;
        audioEl.setAttribute('playsinline', 'true');
      }
      await audioEl.play();
      setMode('audio-fallback');
      return true;
    } catch {
      return false;
    }
  };

  const onVisibilityChange = () => {
    if (active && document.visibilityState === 'visible') {
      void tryAcquireWakeLock().then((ok) => {
        if (!ok && active) {
          void startSilentAudio();
        }
      });
    }
  };

  return {
    async enable(): Promise<WakeLockMode> {
      active = true;
      document.addEventListener('visibilitychange', onVisibilityChange);
      const wakeOk = await tryAcquireWakeLock();
      if (wakeOk) return mode;
      const audioOk = await startSilentAudio();
      if (audioOk) return mode;
      setMode('inactive');
      return mode;
    },
    disable(): void {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
      if (audioEl) {
        audioEl.pause();
        audioEl.currentTime = 0;
      }
      setMode('inactive');
    },
    getMode(): WakeLockMode {
      return mode;
    },
  };
}
