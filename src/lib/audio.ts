/**
 * Subtle synthesized Web Audio feedback (zero external MP3 assets required).
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  freq: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
  delaySec = 0,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function unlockAudio(): void {
  getAudioContext();
}

export function playWordValid(muted = false): void {
  if (muted) return;
  playTone(587.33, 0.11, 'triangle', 0.08, 0); // D5
  playTone(880, 0.16, 'triangle', 0.09, 0.06); // A5
}

export function playWordDuplicate(muted = false): void {
  if (muted) return;
  playTone(392, 0.12, 'sine', 0.05, 0);
}

export function playWordInvalid(muted = false): void {
  if (muted) return;
  playTone(220, 0.14, 'sawtooth', 0.04, 0);
}

export function playTick(urgent = false, muted = false): void {
  if (muted) return;
  playTone(urgent ? 988 : 740, urgent ? 0.09 : 0.05, 'square', urgent ? 0.045 : 0.025, 0);
}

export function playRoundStart(muted = false): void {
  if (muted) return;
  playTone(523.25, 0.14, 'triangle', 0.09, 0); // C5
  playTone(659.25, 0.14, 'triangle', 0.09, 0.11); // E5
  playTone(783.99, 0.24, 'triangle', 0.1, 0.22); // G5
}

export function playRoundEnd(muted = false): void {
  if (muted) return;
  playTone(659.25, 0.22, 'triangle', 0.1, 0);
  playTone(523.25, 0.22, 'triangle', 0.1, 0.16);
  playTone(392.0, 0.45, 'triangle', 0.11, 0.32);
}

export function playRevealFlourish(muted = false): void {
  if (muted) return;
  playTone(523.25, 0.16, 'triangle', 0.08, 0);
  playTone(659.25, 0.16, 'triangle', 0.08, 0.09);
  playTone(783.99, 0.16, 'triangle', 0.08, 0.18);
  playTone(1046.5, 0.38, 'triangle', 0.1, 0.27);
}
