import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  Flag,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Volume2,
  VolumeX,
  BookOpen,
  Home,
  Lightbulb,
  LogOut,
  Trophy,
} from 'lucide-react';
import {
  getWordMeaning,
  MAX_PLAYERS,
  pickMissedGems,
  sanitizeRoomCode,
  solveBoard,
  type GridSize,
  type MissedGem,
  type RoundDuration,
} from '../game';
import {
  backendMode,
  createRoom,
  finalizeRound,
  returnToLobby,
  startNewRound,
  updateRoomSettings,
} from '../lib/gameStore';
import {
  playRevealFlourish,
  playRoundEnd,
  playRoundStart,
  playTick,
  unlockAudio,
} from '../lib/audio';
import { clearLastTvRoom, loadLastTvRoom, saveLastTvRoom } from '../lib/session';
import { createKeepAwakeController, type WakeLockMode } from '../lib/wakeLock';
import { BoardView } from '../components/BoardView';
import { QrCodeBox } from '../components/QrCodeBox';
import { WordMeaningCard } from '../components/WordMeaningCard';
import { useCountdown, useDictionary, useMergedMeanings, useRoomLive } from '../hooks/useRoom';

interface TvPageProps {
  navigate: (path: string) => void;
}

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function TvPage({ navigate }: TvPageProps) {
  const dict = useDictionary();
  const [roomCode, setRoomCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('room');
    if (fromUrl && sanitizeRoomCode(fromUrl).length === 4) {
      return sanitizeRoomCode(fromUrl);
    }
    return null;
  });
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [wakeMode, setWakeMode] = useState<WakeLockMode>('inactive');
  const [revealTab, setRevealTab] = useState<'bank' | 'players' | 'flags'>('bank');
  const [selectedGem, setSelectedGem] = useState<MissedGem | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const finalizedGuardRef = useRef<number>(0);
  const initStartedRef = useRef(false);
  const lastStatusRef = useRef<string | null>(null);
  const lastTickRef = useRef<number>(-1);
  const keepAwakeRef = useRef<ReturnType<typeof createKeepAwakeController> | null>(null);

  const { room, players, submissions, flaggedWords, error, refresh } = useRoomLive(roomCode);
  const secondsLeft = useCountdown(room?.endsAt ?? null, room?.status === 'playing');

  // Auto-create fresh room when ?new=1 is present, otherwise restore last room on mount
  useEffect(() => {
    if (roomCode || creating || initStartedRef.current) return;
    initStartedRef.current = true;
    setCreating(true);
    const params = new URLSearchParams(window.location.search);
    const forceNew = params.get('new') === '1';
    const saved = forceNew ? null : loadLastTvRoom();

    const init = async () => {
      try {
        if (saved && saved.length === 4) {
          setRoomCode(saved);
          window.history.replaceState({}, '', `/tv?room=${saved}`);
          return;
        }
        const created = await createRoom({ gridSize: 4, roundDurationSec: 120, juniorMode: false });
        saveLastTvRoom(created.code);
        setRoomCode(created.code);
        window.history.replaceState({}, '', `/tv?room=${created.code}`);
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Unable to create room.');
      } finally {
        setCreating(false);
      }
    };
    void init();
  }, [roomCode, creating]);

  // If saved room was deleted/missing, create a fresh room automatically
  useEffect(() => {
    if (error && roomCode && !creating && error.includes('not found')) {
      setCreating(true);
      createRoom({ gridSize: 4, roundDurationSec: 120, juniorMode: false })
        .then((created) => {
          saveLastTvRoom(created.code);
          setRoomCode(created.code);
          window.history.replaceState({}, '', `/tv?room=${created.code}`);
          setStatusError(null);
        })
        .catch((err) => {
          setStatusError(err instanceof Error ? err.message : 'Could not create new room.');
        })
        .finally(() => setCreating(false));
    }
  }, [error, roomCode, creating]);

  // Enable Screen Wake Lock + silent audio fallback on Fire TV / Amazon Silk
  useEffect(() => {
    const controller = createKeepAwakeController((mode) => setWakeMode(mode));
    keepAwakeRef.current = controller;
    void controller.enable();

    const onFirstGesture = () => {
      unlockAudio();
      if (controller.getMode() !== 'wakelock') {
        void controller.enable();
      }
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      controller.disable();
    };
  }, []);

  // Audio cues on round transitions & final 10 seconds
  useEffect(() => {
    if (!room) return;
    if (lastStatusRef.current && lastStatusRef.current !== room.status) {
      if (room.status === 'playing') {
        playRoundStart(muted);
        setSelectedGem(null);
      } else if (room.status === 'reveal') {
        playRevealFlourish(muted);
      }
    }
    lastStatusRef.current = room.status;
  }, [room, muted]);

  useEffect(() => {
    if (room?.status !== 'playing') {
      lastTickRef.current = -1;
      return;
    }
    if (secondsLeft > 0 && secondsLeft <= 10 && secondsLeft !== lastTickRef.current) {
      lastTickRef.current = secondsLeft;
      playTick(secondsLeft <= 5, muted);
    }
  }, [secondsLeft, room?.status, muted]);

  // Authoritative auto-finalize when synced countdown reaches 0
  useEffect(() => {
    if (!room || room.status !== 'playing' || !room.endsAt) return;
    if (secondsLeft > 0) return;
    if (finalizedGuardRef.current === room.roundNumber) return;

    finalizedGuardRef.current = room.roundNumber;
    playRoundEnd(muted);
    finalizeRound(room.code, room.roundNumber)
      .then(() => refresh())
      .catch(() => {
        finalizedGuardRef.current = 0;
      });
  }, [secondsLeft, room, muted, refresh]);

  const handleCreateFreshRoom = async () => {
    unlockAudio();
    setBusy(true);
    setStatusError(null);
    try {
      const created = await createRoom({
        gridSize: room?.gridSize ?? 4,
        roundDurationSec: room?.roundDurationSec ?? 120,
        juniorMode: room?.juniorMode ?? false,
      });
      saveLastTvRoom(created.code);
      setRoomCode(created.code);
      window.history.replaceState({}, '', `/tv?room=${created.code}`);
      finalizedGuardRef.current = 0;
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleExitGame = () => {
    clearLastTvRoom();
    navigate('/');
  };

  const handleReturnToLobby = async () => {
    if (!room || room.status === 'lobby') return;
    setBusy(true);
    setStatusError(null);
    try {
      await returnToLobby(room.code);
      finalizedGuardRef.current = 0;
      await refresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not return to the room lobby.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartRound = useCallback(async () => {
    if (!room || !dict) return;
    unlockAudio();
    setBusy(true);
    setStatusError(null);
    try {
      finalizedGuardRef.current = 0;
      await startNewRound(room, dict.seedWords);
      await refresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to start round.');
    } finally {
      setBusy(false);
    }
  }, [room, dict, refresh]);

  const handleEndEarly = async () => {
    if (!room || room.status !== 'playing') return;
    setBusy(true);
    try {
      finalizedGuardRef.current = room.roundNumber;
      await finalizeRound(room.code, room.roundNumber);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSettingChange = async (
    patch: Partial<{ gridSize: GridSize; roundDurationSec: RoundDuration; juniorMode: boolean }>,
  ) => {
    if (!room) return;
    try {
      await updateRoomSettings(room.code, patch);
      await refresh();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not update setting.');
    }
  };

  // Live word count per player during active round (words stay hidden to prevent copying!)
  const liveWordCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!room) return map;
    for (const sub of submissions) {
      if (sub.roundNumber === room.roundNumber) {
        map.set(sub.playerId, (map.get(sub.playerId) ?? 0) + 1);
      }
    }
    return map;
  }, [submissions, room]);

  // Solve board during reveal to compute "Did You Know / Missed Gems"
  const revealSummary = room?.roundSummary ?? null;
  const roundWinnerScore = revealSummary?.players.reduce(
    (highest, player) => Math.max(highest, player.roundScore),
    0,
  ) ?? 0;
  const roundWinners = revealSummary?.players.filter(
    (player) => roundWinnerScore > 0 && player.roundScore === roundWinnerScore,
  ) ?? [];
  const foundWordsList = useMemo(() => {
    if (!revealSummary) return [];
    const set = new Set<string>();
    for (const p of revealSummary.players) {
      for (const w of p.words) set.add(w.word);
    }
    return Array.from(set);
  }, [revealSummary]);

  const solvedRevealBoard = useMemo(() => {
    if (!room || room.status !== 'reveal' || !dict || room.board.length === 0) return [];
    return solveBoard(room.board, room.gridSize, dict.validatorWords);
  }, [room, dict]);

  const missedGemsRaw = useMemo(() => {
    if (!dict || solvedRevealBoard.length === 0) return [];
    return pickMissedGems(solvedRevealBoard, foundWordsList, dict.meanings, 5);
  }, [solvedRevealBoard, foundWordsList, dict]);

  const allMeaningLookupWords = useMemo(
    () => Array.from(new Set([...foundWordsList, ...missedGemsRaw.map((g) => g.word)])),
    [foundWordsList, missedGemsRaw],
  );
  const meanings = useMergedMeanings(dict?.meanings ?? {}, allMeaningLookupWords);

  const missedGems = useMemo(
    () =>
      missedGemsRaw.map((gem) => ({
        ...gem,
        meaning: getWordMeaning(gem.word, meanings),
      })),
    [missedGemsRaw, meanings],
  );

  // Build shared Round Word Bank for reveal
  const roundWordBank = useMemo(() => {
    if (!revealSummary) return [];
    const map = new Map<
      string,
      {
        word: string;
        aksharaCount: number;
        points: number;
        isDuplicate: boolean;
        foundBy: string[];
      }
    >();
    for (const player of revealSummary.players) {
      for (const w of player.words) {
        const existing = map.get(w.word);
        if (existing) {
          existing.foundBy.push(player.nickname);
          existing.isDuplicate = existing.foundBy.length > 1 || w.isDuplicate;
          existing.points = existing.isDuplicate ? 0 : w.points;
        } else {
          map.set(w.word, {
            word: w.word,
            aksharaCount: w.aksharaCount,
            points: w.isDuplicate ? 0 : w.points,
            isDuplicate: w.isDuplicate,
            foundBy: [player.nickname],
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (Number(a.isDuplicate) !== Number(b.isDuplicate)) {
        return Number(a.isDuplicate) - Number(b.isDuplicate);
      }
      if (b.points !== a.points) return b.points - a.points;
      if (b.aksharaCount !== a.aksharaCount) return b.aksharaCount - a.aksharaCount;
      return a.word.localeCompare(b.word, 'hi');
    });
  }, [revealSummary]);

  const joinUrl = room ? `${window.location.origin}/play?room=${room.code}` : '';
  const totalDuration = room?.roundDurationSec ?? 120;
  const pctLeft = totalDuration > 0 ? Math.min(100, (secondsLeft / totalDuration) * 100) : 0;
  const isUrgent = room?.status === 'playing' && secondsLeft <= 15;

  const roundFlags = useMemo(() => {
    if (!room) return [];
    return flaggedWords.filter((f) => f.roundNumber === room.roundNumber || f.roundNumber === 0);
  }, [flaggedWords, room]);

  return (
    <div className="bg-jaal-backdrop bg-jaal-pattern min-h-[100dvh] w-full text-parchment-50">
      <div className="tv-safe-area flex flex-col justify-between gap-3">
        {/* Top TV Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2 text-left transition hover:opacity-90"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-saffron-500 to-marigold-400 font-hindi text-xl font-extrabold text-indigoInk-900 shadow-lg">
              श
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-hindi text-xl font-extrabold leading-none text-white lg:text-2xl">
                  शब्द जाल
                </h1>
                <span className="font-display text-sm font-bold tracking-wider text-marigold-400 lg:text-base">
                  SHABD JAAL
                </span>
              </div>
              <p className="text-[10px] font-semibold text-parchment-200/70">
                {room ? `Room ${room.code} • Round ${Math.max(1, room.roundNumber || 1)}` : 'Starting lobby…'}
                {backendMode === 'local' ? ' • Local Demo Mode' : ''}
              </p>
            </div>
          </button>

          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={handleReturnToLobby}
              disabled={busy || !room}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-2 text-[11px] font-bold text-parchment-100 transition hover:bg-white/20 sm:text-xs"
            >
              <Home className="h-3.5 w-3.5" />
              Return to Lobby
            </button>
            <button
              type="button"
              onClick={handleExitGame}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-2 text-[11px] font-bold text-parchment-100 transition hover:bg-white/20 sm:text-xs"
            >
              <LogOut className="h-3.5 w-3.5" />
              Exit Game
            </button>
            {/* Wake-lock status pill */}
            <div
              title="Keep-Awake protects Fire TV Silk from dimming"
              className="hidden items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-parchment-200/80 sm:inline-flex"
            >
              <Sun
                className={`h-3.5 w-3.5 ${
                  wakeMode === 'wakelock'
                    ? 'text-emerald-400'
                    : wakeMode === 'audio-fallback'
                      ? 'text-marigold-400'
                      : 'text-parchment-200/40'
                }`}
              />
              {wakeMode === 'wakelock'
                ? 'Awake'
                : wakeMode === 'audio-fallback'
                  ? 'Audio Keep-Awake'
                  : 'Tap to Keep Awake'}
            </div>

            <button
              type="button"
              onClick={() => {
                unlockAudio();
                setMuted((m) => !m);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-parchment-50 transition hover:bg-white/20"
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>

            {room && room.status === 'lobby' && (
              <button
                type="button"
                onClick={handleCreateFreshRoom}
                disabled={busy}
                className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-parchment-100 transition hover:bg-white/20"
              >
                New Code
              </button>
            )}
          </div>
        </header>

        {statusError && (
          <div className="rounded-2xl border border-lotus-500/40 bg-lotus-500/15 px-5 py-3 text-sm font-semibold text-rose-200">
            {statusError}
          </div>
        )}

        {/* Loading state */}
        {!room && (
          <div className="flex flex-1 items-center justify-center">
            <div className="rounded-3xl border border-white/10 bg-indigoInk-800/70 px-10 py-8 text-center">
              <div className="font-hindi text-3xl font-extrabold text-marigold-400">तैयारी हो रही है…</div>
              <p className="mt-2 text-sm text-parchment-200/75">Creating your living-room game lobby.</p>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* LOBBY STATE                                                       */}
        {/* ================================================================= */}
        {room && room.status === 'lobby' && (
          <main className="grid flex-1 items-center gap-3 lg:grid-cols-12">
            {/* Left: QR Code & Room Code */}
            <section className="flex flex-col items-center rounded-2xl border border-marigold-400/30 bg-indigoInk-800/70 p-3 text-center shadow-tv-card backdrop-blur-sm lg:col-span-5 lg:p-4">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-saffron-500/20 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-marigold-400">
                Scan with iPhone Camera
              </span>

              <div className="mt-2">
                <QrCodeBox value={joinUrl} size={180} />
              </div>

              <div className="mt-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-parchment-200/60">
                  Room Code
                </p>
                <div className="font-display text-5xl font-extrabold tracking-[0.22em] text-marigold-400 drop-shadow lg:text-6xl">
                  {room.code}
                </div>
                <p className="mt-1 text-[10px] font-medium text-parchment-200/65 break-all">
                  {joinUrl}
                </p>
              </div>
            </section>

            {/* Right: 6 Player Slots + Settings + Start */}
            <section className="flex h-full flex-col justify-start gap-2 lg:col-span-7">
              <div className="rounded-2xl border border-white/10 bg-indigoInk-800/70 p-3 shadow-tv-card backdrop-blur-sm">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
                    <Users className="h-5 w-5 text-marigold-400" />
                    Players ({players.length}/{MAX_PLAYERS})
                  </h2>
                  <span className="text-[10px] font-semibold text-teal-300">
                    Player 1 controls rounds from their phone.
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {Array.from({ length: MAX_PLAYERS }, (_, i) => {
                    const slot = i + 1;
                    const player = players.find((p) => p.slotNumber === slot);
                    return (
                      <div
                        key={slot}
                        className={`flex min-h-[66px] flex-col justify-between rounded-xl border p-2 transition-all ${
                          player
                            ? 'animate-pop border-parchment-200/30 bg-white/10 shadow-md'
                            : 'border-dashed border-white/15 bg-white/[0.03]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-xl text-sm font-extrabold text-white"
                            style={{
                              backgroundColor: player ? player.avatarColor : 'rgba(255,255,255,0.08)',
                            }}
                          >
                            {slot}
                          </span>
                          {player?.isHost && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-marigold-400/20 px-2 py-0.5 text-[10px] font-bold uppercase text-marigold-400">
                              <Crown className="h-3 w-3" />
                              Host
                            </span>
                          )}
                          {player && !player.isHost && player.isReady && (
                            <ShieldCheck className="h-4 w-4 text-emerald-400" />
                          )}
                        </div>
                        <div className="mt-1 truncate font-display text-sm font-bold text-white">
                          {player ? player.nickname : 'Waiting…'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-marigold-400/25 bg-indigoInk-800/70 px-3 py-2 shadow-tv-card backdrop-blur-sm">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-parchment-200/65">
                  Round Length
                </p>
                <div className="flex gap-2">
                  {([90, 120, 180] as RoundDuration[]).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => handleSettingChange({ roundDurationSec: sec })}
                      className={`flex-1 rounded-lg py-2 text-xs font-extrabold transition ${
                        room.roundDurationSec === sec
                          ? 'bg-marigold-400 text-indigoInk-900'
                          : 'bg-white/10 text-parchment-100 hover:bg-white/20'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Game Settings & Start Round */}
              <div className="rounded-2xl border border-white/10 bg-indigoInk-800/70 p-3 shadow-tv-card backdrop-blur-sm">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-parchment-200/65">
                      Grid Preset
                    </p>
                    <div className="flex gap-2">
                      {([4, 6] as GridSize[]).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => handleSettingChange({ gridSize: sz })}
                          className={`flex-1 rounded-lg py-2 text-[10px] font-extrabold transition ${
                            room.gridSize === sz
                              ? 'bg-peacock-500 text-white'
                              : 'bg-white/10 text-parchment-100 hover:bg-white/20'
                          }`}
                        >
                          {sz === 4 ? '4×4 Classic' : '6×6 Challenge'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-parchment-200/65">
                      Kid Helper
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSettingChange({ juniorMode: !room.juniorMode })}
                      className={`flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-extrabold transition ${
                        room.juniorMode
                          ? 'bg-teal-400 text-indigoInk-900'
                          : 'bg-white/10 text-parchment-100 hover:bg-white/20'
                      }`}
                    >
                      <Lightbulb className="h-4 w-4" />
                      {room.juniorMode ? 'Junior Mode ON' : 'Junior Mode OFF'}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStartRound}
                  disabled={busy || !dict}
                  className="mt-3 flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-saffron-500 via-marigold-400 to-saffron-400 px-6 py-3 font-display text-xl font-extrabold text-indigoInk-900 shadow-xl transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
                >
                  <Play className="h-6 w-6 fill-current" />
                  {busy ? 'Generating Board…' : 'Start Round'}
                </button>
              </div>
            </section>
          </main>
        )}

        {/* ================================================================= */}
        {/* ACTIVE ROUND STATE                                                */}
        {/* ================================================================= */}
        {room && room.status === 'playing' && (
          <main className="grid flex-1 items-center gap-6 lg:grid-cols-12">
            {/* Large TV Board Preview */}
            <section className="flex flex-col items-center lg:col-span-7">
              <div className="w-full max-w-[600px]">
                <BoardView board={room.board} gridSize={room.gridSize} />
              </div>
            </section>

            {/* Synced Countdown + Live Word Counts (words hidden!) */}
            <section className="flex flex-col gap-5 lg:col-span-5">
              <div className="rounded-[2rem] border border-white/15 bg-indigoInk-800/80 p-6 text-center shadow-tv-card">
                <p className="text-xs font-bold uppercase tracking-[0.22em] text-parchment-200/65">
                  Time Remaining
                </p>
                <div
                  className={`mt-1 font-display text-7xl font-extrabold tabular-nums leading-none lg:text-8xl ${
                    isUrgent ? 'animate-pulse-soft text-rose-400' : 'text-marigold-400'
                  }`}
                >
                  {formatClock(secondsLeft)}
                </div>
                <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isUrgent
                        ? 'bg-gradient-to-r from-lotus-500 to-rose-400'
                        : 'bg-gradient-to-r from-peacock-500 to-marigold-400'
                    }`}
                    style={{ width: `${pctLeft}%` }}
                  />
                </div>
              </div>

              <div className="rounded-[2rem] border border-white/15 bg-indigoInk-800/80 p-6 shadow-tv-card">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="font-display text-xl font-bold text-white">Live Word Counts</h2>
                  <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-parchment-200/75">
                    Words hidden until reveal
                  </span>
                </div>

                <div className="space-y-3">
                  {players.length === 0 ? (
                    <p className="py-4 text-center text-sm text-parchment-200/60">
                      Players can still join at {room.code}!
                    </p>
                  ) : (
                    players.map((p) => {
                      const count = liveWordCounts.get(p.id) ?? 0;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white"
                              style={{ backgroundColor: p.avatarColor }}
                            >
                              {p.slotNumber}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-display text-lg font-bold text-white">
                                {p.nickname}
                              </div>
                              <div className="text-xs font-medium text-parchment-200/60">
                                Total: {p.score} pts
                              </div>
                            </div>
                          </div>

                          <div className="rounded-xl bg-marigold-400/20 px-4 py-1.5 font-display text-2xl font-extrabold text-marigold-400">
                            {count}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleEndEarly}
                  disabled={busy}
                  className="mt-5 w-full rounded-xl border border-white/15 bg-white/10 py-2.5 text-xs font-bold uppercase tracking-wider text-parchment-200 transition hover:bg-white/20"
                >
                  End Round & Reveal Now
                </button>
              </div>
            </section>
          </main>
        )}

        {/* ================================================================= */}
        {/* REVEAL STATE                                                      */}
        {/* ================================================================= */}
        {room && room.status === 'reveal' && revealSummary && (
          <main className="grid flex-1 gap-5 lg:grid-cols-12">
            {/* Left column: Leaderboard with duplicate strikethroughs */}
            <section className="flex flex-col gap-4 lg:col-span-5">
              <div className="rounded-[2rem] border border-marigold-400/30 bg-indigoInk-800/80 p-5 shadow-tv-card">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-2xl font-extrabold text-white">
                    <Crown className="h-6 w-6 text-marigold-400" />
                    Round {revealSummary.roundNumber} Results
                  </h2>
                  <button
                    type="button"
                    onClick={handleStartRound}
                    disabled={busy || !dict}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-saffron-500 to-marigold-400 px-4 py-2 font-display text-sm font-extrabold text-indigoInk-900 shadow-lg transition hover:brightness-110"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Play Again
                  </button>
                </div>

                <p className="mb-3 text-xs font-medium text-parchment-200/70">
                  Shared words are crossed out (<span className="line-through decoration-lotus-500">0 pts</span>).
                  Only unique Hindi finds score!
                </p>

                <div className="mb-3 flex items-center gap-3 rounded-2xl border border-marigold-400/40 bg-marigold-400/10 px-4 py-3">
                  <Trophy className="h-6 w-6 shrink-0 text-marigold-400" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-marigold-400">
                      {roundWinners.length > 1 ? 'Round Winners' : 'Round Winner'}
                    </p>
                    <p className="truncate font-display text-lg font-extrabold text-white">
                      {roundWinners.length > 0
                        ? roundWinners.map((player) => player.nickname).join(' & ')
                        : 'No points scored this round'}
                    </p>
                    {roundWinnerScore > 0 && (
                      <p className="text-xs font-semibold text-parchment-200/75">
                        {roundWinnerScore} round points
                      </p>
                    )}
                  </div>
                </div>

                <div className="jaal-scroll max-h-[38vh] space-y-3 overflow-y-auto pr-1">
                  {revealSummary.players.map((p, rank) => (
                    <div
                      key={p.playerId}
                      className={`rounded-2xl border p-4 ${
                        rank === 0
                          ? 'border-marigold-400/60 bg-marigold-400/10'
                          : 'border-white/10 bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <span className="font-display text-xl font-extrabold text-marigold-400">
                            #{rank + 1}
                          </span>
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-extrabold text-white"
                            style={{ backgroundColor: p.avatarColor }}
                          >
                            {p.slotNumber}
                          </span>
                          <span className="font-display text-lg font-bold text-white">
                            {p.nickname}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="font-display text-xl font-extrabold text-white">
                            {p.totalScore} pts
                          </span>
                          <span className="ml-2 rounded-lg bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300">
                            +{p.roundScore}
                          </span>
                        </div>
                      </div>

                      {p.words.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {p.words.map((w) => (
                            <span
                              key={w.word}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-hindi text-sm font-bold ${
                                w.isDuplicate
                                  ? 'bg-lotus-500/15 text-rose-200/75 line-through decoration-lotus-500 decoration-2'
                                  : 'bg-white/15 text-parchment-50'
                              }`}
                            >
                              {w.word}
                              <span className="font-sans text-[11px] opacity-80">
                                {w.isDuplicate ? '0' : `+${w.points}`}
                              </span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs italic text-parchment-200/50">
                          No scored words this round
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Mini Board for highlighting Missed Gems path */}
              <div className="rounded-[2rem] border border-white/10 bg-indigoInk-800/80 p-4 shadow-tv-card">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    {selectedGem
                      ? `Path for ${selectedGem.word} (+${selectedGem.points} pts)`
                      : 'Tap a Missed Gem to spotlight its path'}
                  </span>
                </div>
                <div className="mx-auto max-w-[260px]">
                  <BoardView
                    board={room.board}
                    gridSize={room.gridSize}
                    highlightPath={selectedGem?.path ?? []}
                    compact
                  />
                </div>
              </div>
            </section>

            {/* Right column: Word Meaning Cards + Did You Know / Missed Gems + Flags */}
            <section className="flex flex-col gap-4 lg:col-span-7">
              {/* Did You Know / Missed Gems */}
              <div className="rounded-[2rem] border border-teal-400/35 bg-peacock-900/50 p-5 shadow-tv-card backdrop-blur-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 font-display text-xl font-extrabold text-teal-200">
                    <Sparkles className="h-5 w-5 text-marigold-400" />
                    Did You Know? / Missed Gems
                  </h2>
                  <span className="text-xs font-semibold text-teal-200/75">
                    {solvedRevealBoard.length} total words on this board
                  </span>
                </div>

                {missedGems.length > 0 ? (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {missedGems.map((gem) => (
                      <WordMeaningCard
                        key={gem.word}
                        word={gem.word}
                        meaning={gem.meaning}
                        points={gem.points}
                        aksharaCount={gem.aksharaCount}
                        compact
                        active={selectedGem?.word === gem.word}
                        onSelect={() =>
                          setSelectedGem((prev) => (prev?.word === gem.word ? null : gem))
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-teal-100/75">
                    Incredible! Your family found every high-value word on this board!
                  </p>
                )}
              </div>

              {/* Word Meaning Bank */}
              <div className="flex flex-1 flex-col rounded-[2rem] border border-white/10 bg-indigoInk-800/80 p-5 shadow-tv-card">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-xl font-extrabold text-white">
                    <BookOpen className="h-5 w-5 text-marigold-400" />
                    Word Meaning Cards
                  </h2>
                  <div className="flex gap-1.5 rounded-xl bg-white/10 p-1">
                    <button
                      type="button"
                      onClick={() => setRevealTab('bank')}
                      className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                        revealTab === 'bank'
                          ? 'bg-marigold-400 text-indigoInk-900'
                          : 'text-parchment-200 hover:text-white'
                      }`}
                    >
                      Word Bank ({roundWordBank.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevealTab('players')}
                      className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                        revealTab === 'players'
                          ? 'bg-marigold-400 text-indigoInk-900'
                          : 'text-parchment-200 hover:text-white'
                      }`}
                    >
                      By Player
                    </button>
                    <button
                      type="button"
                      onClick={() => setRevealTab('flags')}
                      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-bold transition ${
                        revealTab === 'flags'
                          ? 'bg-marigold-400 text-indigoInk-900'
                          : 'text-parchment-200 hover:text-white'
                      }`}
                    >
                      <Flag className="h-3 w-3" />
                      Flags ({roundFlags.length})
                    </button>
                  </div>
                </div>

                <div className="jaal-scroll max-h-[38vh] flex-1 overflow-y-auto pr-1">
                  {revealTab === 'bank' && (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {roundWordBank.length === 0 ? (
                        <p className="col-span-2 py-8 text-center text-sm text-parchment-200/60">
                          No words submitted this round. Hit Play Again for a fresh board!
                        </p>
                      ) : (
                        roundWordBank.map((entry) => (
                          <WordMeaningCard
                            key={entry.word}
                            word={entry.word}
                            meaning={getWordMeaning(entry.word, meanings)}
                            points={entry.points}
                            aksharaCount={entry.aksharaCount}
                            isDuplicate={entry.isDuplicate}
                            foundBy={entry.foundBy}
                            compact
                          />
                        ))
                      )}
                    </div>
                  )}

                  {revealTab === 'players' && (
                    <div className="space-y-4">
                      {revealSummary.players.map((p) => (
                        <div key={p.playerId}>
                          <h3 className="mb-2 flex items-center gap-2 font-display text-base font-bold text-marigold-400">
                            <span
                              className="h-3 w-3 rounded-full"
                              style={{ backgroundColor: p.avatarColor }}
                            />
                            {p.nickname} (+{p.roundScore} pts)
                          </h3>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {p.words.length === 0 ? (
                              <p className="text-xs italic text-parchment-200/50">No words found.</p>
                            ) : (
                              p.words.map((w) => (
                                <WordMeaningCard
                                  key={`${p.playerId}-${w.word}`}
                                  word={w.word}
                                  meaning={getWordMeaning(w.word, meanings)}
                                  points={w.points}
                                  aksharaCount={w.aksharaCount}
                                  isDuplicate={w.isDuplicate}
                                  compact
                                />
                              ))
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {revealTab === 'flags' && (
                    <div className="space-y-2.5">
                      {roundFlags.length === 0 ? (
                        <p className="py-8 text-center text-sm text-parchment-200/60">
                          No words flagged for family dictionary review.
                        </p>
                      ) : (
                        roundFlags.map((flag) => (
                          <div
                            key={flag.id}
                            className="flex items-start justify-between gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3.5"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-hindi text-xl font-extrabold text-amber-200">
                                  {flag.word}
                                </span>
                                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                                  Check Later
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-parchment-200/80">
                                Flagged by {flag.nickname || 'Player'}: {flag.note || 'Review for family glossary'}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </main>
        )}
      </div>
    </div>
  );
}
