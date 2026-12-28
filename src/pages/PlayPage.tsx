import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Flag,
  Home,
  Lightbulb,
  LogOut,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  BookOpen,
} from 'lucide-react';
import {
  buildWordFromPath,
  countAksharas,
  getWordMeaning,
  hasDictionaryWord,
  isValidPath,
  pickMissedGems,
  sanitizeRoomCode,
  scoreForTileCount,
  solveBoard,
  type GridSize,
  type LocalFeedback,
  type RoundDuration,
} from '../game';
import {
  finalizeRound,
  flagWordForFamilyReview,
  joinRoom,
  returnToLobby,
  startNewRound,
  submitWord,
  togglePlayerReady,
  updateRoomSettings,
} from '../lib/gameStore';
import {
  playRevealFlourish,
  playRoundEnd,
  playRoundStart,
  playWordDuplicate,
  playWordInvalid,
  playWordValid,
  unlockAudio,
} from '../lib/audio';
import { clearPlayerSession, loadPlayerSession, savePlayerSession } from '../lib/session';
import { SwipeBoard } from '../components/SwipeBoard';
import { WordMeaningCard } from '../components/WordMeaningCard';
import { useCountdown, useDictionary, useMergedMeanings, useRoomLive } from '../hooks/useRoom';

interface PlayPageProps {
  navigate: (path: string) => void;
}

function PageActions({ onReturn, onExit }: { onReturn: () => void; onExit: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={onReturn}
        aria-label="Return to lobby"
        title="Return to lobby"
        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1.5 text-[10px] font-bold text-parchment-100 transition hover:bg-white/20 sm:text-xs"
      >
        <Home className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Return to Lobby</span>
        <span className="sm:hidden">Lobby</span>
      </button>
      <button
        type="button"
        onClick={onExit}
        aria-label="Exit game"
        title="Exit game"
        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1.5 text-[10px] font-bold text-parchment-100 transition hover:bg-white/20 sm:text-xs"
      >
        <LogOut className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Exit Game</span>
        <span className="sm:hidden">Exit</span>
      </button>
    </div>
  );
}

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatErrorDetails(error: unknown): string {
  if (error instanceof Error) {
    const diagnostic = error as Error & {
      backendError?: unknown;
      code?: unknown;
      details?: unknown;
      hint?: unknown;
      status?: unknown;
    };
    const lines = [`${error.name}: ${error.message}`];
    for (const key of ['code', 'status', 'details', 'hint'] as const) {
      const value = diagnostic[key];
      if (value !== undefined && value !== null && value !== '') {
        lines.push(`${key}: ${String(value)}`);
      }
    }
    if (diagnostic.backendError !== undefined) {
      try {
        lines.push(`Backend error:\n${JSON.stringify(diagnostic.backendError, null, 2)}`);
      } catch {
        lines.push(`Backend error: ${String(diagnostic.backendError)}`);
      }
    }
    if (error.stack) lines.push(`Stack:\n${error.stack}`);
    return lines.join('\n');
  }

  try {
    return JSON.stringify(error, null, 2) ?? String(error);
  } catch {
    return String(error);
  }
}

export function PlayPage({ navigate }: PlayPageProps) {
  const dict = useDictionary();
  const initialRoomParam = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return sanitizeRoomCode(params.get('room') ?? '');
  }, []);

  const [codeInput, setCodeInput] = useState(initialRoomParam);
  const [nicknameInput, setNicknameInput] = useState(() => loadPlayerSession()?.nickname ?? '');
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(() => {
    const saved = loadPlayerSession(initialRoomParam || undefined);
    return saved?.roomCode ?? null;
  });
  const [playerId, setPlayerId] = useState<string | null>(() => {
    const saved = loadPlayerSession(initialRoomParam || undefined);
    return saved?.playerId ?? null;
  });
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinErrorDetails, setJoinErrorDetails] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  // Active round swipe states
  const [previewWord, setPreviewWord] = useState('');
  const [previewTiles, setPreviewTiles] = useState(0);
  const [myLocalWords, setMyLocalWords] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<LocalFeedback | null>(null);
  const [hintIndices, setHintIndices] = useState<number[]>([]);
  const [flaggedSet, setFlaggedSet] = useState<Set<string>>(new Set());
  const [customFlagWord, setCustomFlagWord] = useState('');
  const [customFlagNote, setCustomFlagNote] = useState('');
  const [revealTab, setRevealTab] = useState<'mine' | 'gems'>('mine');

  const feedbackSeqRef = useRef(0);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastRoundRef = useRef<number>(0);
  const lastStatusRef = useRef<string | null>(null);
  const finalizedRef = useRef<number>(0);

  const { room, players, submissions, refresh } = useRoomLive(activeRoomCode);
  const secondsLeft = useCountdown(room?.endsAt ?? null, room?.status === 'playing');

  const me = useMemo(
    () => (playerId ? players.find((p) => p.id === playerId) ?? null : null),
    [players, playerId],
  );
  const isHost = Boolean(me && (me.isHost || room?.hostPlayerId === me.id || me.slotNumber === 1));

  // Lock outer Safari scrolling while actively swiping
  useEffect(() => {
    const locked = Boolean(me && room?.status === 'playing');
    document.body.classList.toggle('play-locked', locked);
    return () => {
      document.body.classList.remove('play-locked');
    };
  }, [me, room?.status]);

  // Clear local found-word list on new round & hydrate from server on reconnect
  useEffect(() => {
    if (!room || !playerId) return;
    if (lastRoundRef.current !== room.roundNumber) {
      lastRoundRef.current = room.roundNumber;
      setHintIndices([]);
      setFlaggedSet(new Set());
      setFeedback(null);
      setPreviewWord('');
      setPreviewTiles(0);
    }
    const serverMine = submissions
      .filter((s) => s.playerId === playerId && s.roundNumber === room.roundNumber)
      .map((s) => s.word);

    if (serverMine.length > 0) {
      setMyLocalWords((prev) => Array.from(new Set([...serverMine, ...prev.filter((w) => serverMine.includes(w))])));
    } else if (room.status === 'lobby') {
      setMyLocalWords([]);
    }
  }, [room, playerId, submissions]);

  // Reconcile if a saved player session was evicted / room reset
  useEffect(() => {
    if (activeRoomCode && playerId && room && players.length > 0 && !me && !joining) {
      // Allow silent reconnect attempt with saved nickname
      const saved = loadPlayerSession(activeRoomCode);
      if (saved) {
        setJoining(true);
        joinRoom(activeRoomCode, saved.nickname, saved.playerId)
          .then((p) => {
            setPlayerId(p.id);
            savePlayerSession({ roomCode: p.roomCode, playerId: p.id, nickname: p.nickname });
            void refresh();
          })
          .catch(() => {
            clearPlayerSession();
            setActiveRoomCode(null);
            setPlayerId(null);
          })
          .finally(() => setJoining(false));
      }
    }
  }, [activeRoomCode, playerId, room, players.length, me, joining, refresh]);

  // Sound cues on transitions
  useEffect(() => {
    if (!room) return;
    if (lastStatusRef.current && lastStatusRef.current !== room.status) {
      if (room.status === 'playing') playRoundStart(false);
      if (room.status === 'reveal') playRevealFlourish(false);
    }
    lastStatusRef.current = room.status;
  }, [room]);

  // Backup auto-finalize if TV tab lagged (idempotent Postgres RPC!)
  useEffect(() => {
    if (!room || room.status !== 'playing' || !room.endsAt) return;
    if (secondsLeft > 0) return;
    if (finalizedRef.current === room.roundNumber) return;

    const timer = window.setTimeout(() => {
      finalizedRef.current = room.roundNumber;
      playRoundEnd(false);
      finalizeRound(room.code, room.roundNumber)
        .then(() => refresh())
        .catch(() => {
          finalizedRef.current = 0;
        });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [secondsLeft, room, refresh]);

  const pushFeedback = useCallback((next: Omit<LocalFeedback, 'id'>) => {
    feedbackSeqRef.current += 1;
    setFeedback({ ...next, id: feedbackSeqRef.current });
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, next.canFlag ? 3600 : 1800);
  }, []);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    setJoinError(null);
    setJoinErrorDetails(null);
    const cleanCode = sanitizeRoomCode(codeInput);
    const cleanName = nicknameInput.trim();
    if (cleanCode.length !== 4) {
      setJoinError('Enter the 4-character room code shown on the TV.');
      return;
    }
    if (!cleanName) {
      setJoinError('Enter your nickname to join!');
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const existing = loadPlayerSession(cleanCode);
      const joined = await joinRoom(cleanCode, cleanName, existing?.playerId ?? null);
      savePlayerSession({
        roomCode: joined.roomCode,
        playerId: joined.id,
        nickname: joined.nickname,
      });
      setActiveRoomCode(joined.roomCode);
      setPlayerId(joined.id);
      window.history.replaceState({}, '', `/play?room=${joined.roomCode}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join room.');
      setJoinErrorDetails(formatErrorDetails(err));
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = () => {
    clearPlayerSession();
    setActiveRoomCode(null);
    setPlayerId(null);
    setMyLocalWords([]);
  };

  const handleExitGame = () => {
    handleLeave();
    navigate('/');
  };

  const handleReturnToLobby = async () => {
    if (!room) {
      navigate('/');
      return;
    }
    if (room.status === 'lobby') return;

    setBusyAction(true);
    setPageError(null);
    try {
      await returnToLobby(room.code);
      finalizedRef.current = 0;
      await refresh();
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Could not return to the room lobby.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleHostStart = async () => {
    if (!room || !dict) return;
    unlockAudio();
    setBusyAction(true);
    try {
      finalizedRef.current = 0;
      setMyLocalWords([]);
      await startNewRound(room, dict.seedWords);
      await refresh();
    } finally {
      setBusyAction(false);
    }
  };

  const handleHostSetting = async (
    patch: Partial<{ gridSize: GridSize; roundDurationSec: RoundDuration; juniorMode: boolean }>,
  ) => {
    if (!room) return;
    await updateRoomSettings(room.code, patch);
    await refresh();
  };

  const handleWordCommit = useCallback(
    async (path: number[], rawWord: string) => {
      unlockAudio();
      if (!room || !me || !dict || room.status !== 'playing') return;

      if (secondsLeft <= 0 && room.endsAt) {
        pushFeedback({ kind: 'round-ended', message: "Time's up!" });
        return;
      }

      if (!isValidPath(path, room.gridSize)) {
        pushFeedback({ kind: 'invalid-path', message: 'Invalid swipe path' });
        return;
      }

      const word = buildWordFromPath(room.board, path);
      const tiles = countAksharas(word);

      if (tiles < 2 || rawWord.length === 0) {
        playWordInvalid(false);
        pushFeedback({ kind: 'too-short', word, message: 'Need at least 2 aksharas' });
        return;
      }

      if (myLocalWords.includes(word)) {
        playWordDuplicate(false);
        pushFeedback({ kind: 'duplicate-in-my-list', word, message: `${word} — already in your list!` });
        return;
      }

      if (!hasDictionaryWord(word, dict.validatorSet)) {
        playWordInvalid(false);
        navigator.vibrate?.(40);
        pushFeedback({
          kind: 'not-in-dict',
          word,
          message: `“${word}” isn't in our word list yet`,
          canFlag: true,
        });
        return;
      }

      const pts = scoreForTileCount(tiles);
      // Optimistic instant feedback!
      setMyLocalWords((prev) => [word, ...prev]);
      playWordValid(false);
      navigator.vibrate?.([18, 24, 18]);
      pushFeedback({
        kind: 'valid',
        word,
        points: pts,
        message: `+${pts} pt${pts === 1 ? '' : 's'}!`,
      });

      const res = await submitWord({
        roomCode: room.code,
        roundNumber: room.roundNumber,
        playerId: me.id,
        word,
        aksharaCount: tiles,
        path,
        endsAt: room.endsAt,
      });

      if (!res.ok) {
        setMyLocalWords((prev) => prev.filter((w) => w !== word));
        if (res.late) {
          pushFeedback({ kind: 'round-ended', message: 'Round ended — word not counted' });
        }
      }
    },
    [room, me, dict, secondsLeft, myLocalWords, pushFeedback],
  );

  const handleFlagWord = async (wordToFlag: string, note?: string) => {
    if (!room || !me) return;
    const saved = await flagWordForFamilyReview({
      roomCode: room.code,
      roundNumber: room.roundNumber,
      playerId: me.id,
      nickname: me.nickname,
      word: wordToFlag,
      note,
    });
    if (saved) {
      setFlaggedSet((prev) => new Set(prev).add(saved.word));
      pushFeedback({
        kind: 'valid',
        word: saved.word,
        message: `Flagged “${saved.word}” for family check!`,
      });
    }
  };

  // Junior Mode: 1-tap starter hint showing 2 tiles of an unfound word
  const handleJuniorHint = () => {
    if (!room || !dict || room.board.length === 0) return;
    const solved = solveBoard(room.board, room.gridSize, dict.validatorWords);
    const unfound = solved.find((w) => !myLocalWords.includes(w.word) && w.path.length >= 2);
    if (!unfound) return;
    setHintIndices(unfound.path.slice(0, 2));
    window.setTimeout(() => setHintIndices([]), 3200);
  };

  // Reveal summary helpers
  const myRevealResult = useMemo(() => {
    if (!room?.roundSummary || !me) return null;
    return room.roundSummary.players.find((p) => p.playerId === me.id) ?? null;
  }, [room?.roundSummary, me]);

  const myRank = useMemo(() => {
    if (!room?.roundSummary || !me) return 1;
    const idx = room.roundSummary.players.findIndex((p) => p.playerId === me.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [room?.roundSummary, me]);

  const missedGemsRaw = useMemo(() => {
    if (!room || room.status !== 'reveal' || !dict || room.board.length === 0) return [];
    const solved = solveBoard(room.board, room.gridSize, dict.validatorWords);
    const foundAll = new Set<string>();
    for (const p of room.roundSummary?.players ?? []) {
      for (const w of p.words) foundAll.add(w.word);
    }
    return pickMissedGems(solved, foundAll, dict.meanings, 4);
  }, [room, dict]);

  const lookupWords = useMemo(() => {
    const mine = myRevealResult?.words.map((w) => w.word) ?? [];
    const gems = missedGemsRaw.map((g) => g.word);
    return Array.from(new Set([...mine, ...gems]));
  }, [myRevealResult, missedGemsRaw]);

  const meanings = useMergedMeanings(dict?.meanings ?? {}, lookupWords);

  // -------------------------------------------------------------------------
  // ONBOARDING / JOIN VIEW
  // -------------------------------------------------------------------------
  if (!activeRoomCode || !playerId || (!me && !room)) {
    return (
      <div className="bg-jaal-backdrop bg-jaal-pattern safe-pt safe-pb flex h-[100dvh] flex-col justify-between overflow-hidden px-3 py-3 text-parchment-50 sm:px-5">
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-saffron-500 to-marigold-400 font-hindi text-xl font-extrabold text-indigoInk-900">
              श
            </div>
            <div>
              <div className="font-hindi text-lg font-extrabold leading-none text-white">शब्द जाल</div>
              <div className="font-display text-xs font-bold tracking-wider text-marigold-400">
                SHABD JAAL
              </div>
            </div>
          </button>
          <PageActions onReturn={handleReturnToLobby} onExit={handleExitGame} />
        </header>

        <main className="mx-auto my-auto w-full max-w-sm rounded-2xl border border-marigold-400/30 bg-indigoInk-800/85 p-4 shadow-tv-card backdrop-blur-sm">
          <h1 className="font-display text-xl font-extrabold text-white">Join the Game</h1>
          <p className="mt-1 text-xs text-parchment-200/75">
            Enter your name and the 4-character code on the TV.
          </p>

          <form onSubmit={handleJoin} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-parchment-200/70">
                Room Code
              </label>
              <input
                type="text"
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={4}
                value={codeInput}
                onChange={(e) => setCodeInput(sanitizeRoomCode(e.target.value))}
                placeholder="ABCD"
                className="w-full rounded-xl border border-white/15 bg-indigoInk-900/90 px-4 py-2.5 text-center font-display text-xl font-extrabold tracking-[0.28em] text-marigold-400 placeholder:text-parchment-200/30 focus:border-marigold-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-parchment-200/70">
                Your Nickname
              </label>
              <input
                type="text"
                autoComplete="given-name"
                maxLength={24}
                value={nicknameInput}
                onChange={(e) => setNicknameInput(e.target.value)}
                placeholder="e.g. Aarav, Nani, Papa"
                className="w-full rounded-xl border border-white/15 bg-indigoInk-900/90 px-4 py-2.5 text-sm font-bold text-white placeholder:text-parchment-200/35 focus:border-teal-400 focus:outline-none"
              />
            </div>

            {joinError && (
              <div className="rounded-xl border border-lotus-500/40 bg-lotus-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                <p className="font-semibold">{joinError}</p>
                {joinErrorDetails && (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-semibold">Technical error details</summary>
                    <pre className="jaal-scroll mt-1 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/20 p-2 text-[10px] leading-relaxed">
                      {joinErrorDetails}
                    </pre>
                  </details>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={joining}
              className="w-full rounded-xl bg-gradient-to-r from-saffron-500 to-marigold-400 py-3 font-display text-base font-extrabold text-indigoInk-900 shadow-lg transition active:scale-[0.98] disabled:opacity-60"
            >
              {joining ? 'Joining…' : 'Join Lobby'}
            </button>
          </form>
        </main>

        <div />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // ACTIVE ROUND SWIPE CONTROLLER
  // -------------------------------------------------------------------------
  if (room && room.status === 'playing') {
    const isUrgent = secondsLeft <= 15;

    return (
      <div className="bg-jaal-backdrop swipe-lock safe-pt safe-pb flex h-[100dvh] w-full flex-col justify-between overflow-hidden px-3.5 text-parchment-50">
        {/* Compact Top HUD */}
        <header className="flex items-center justify-between gap-1 pb-1">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold text-white"
              style={{ backgroundColor: me?.avatarColor ?? '#F97316' }}
            >
              {me?.slotNumber ?? 1}
            </span>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold leading-tight text-white">
                {me?.nickname ?? 'Player'}
              </div>
              <div className="text-[11px] font-semibold text-parchment-200/65">
                {myLocalWords.length} word{myLocalWords.length === 1 ? '' : 's'} • R{room.roundNumber}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <PageActions onReturn={handleReturnToLobby} onExit={handleExitGame} />
            <div
              className={`rounded-xl px-2 py-1.5 font-display text-lg font-extrabold tabular-nums ${
                isUrgent
                  ? 'animate-pulse-soft bg-lotus-500/25 text-rose-300'
                  : 'bg-indigoInk-800/90 text-marigold-400'
              }`}
            >
              {formatClock(secondsLeft)}
            </div>
          </div>
        </header>
        {pageError && (
          <div className="rounded-xl border border-lotus-500/40 bg-lotus-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
            {pageError}
          </div>
        )}

        {/* Live Swipe Word Preview + Instant Feedback */}
        <div className="relative flex min-h-[58px] flex-col items-center justify-center py-1">
          {previewWord ? (
            <div className="flex items-center gap-2.5 rounded-2xl border border-marigold-400/50 bg-indigoInk-800/95 px-5 py-1.5 shadow-lg">
              <span className="font-hindi text-2xl font-extrabold tracking-wide text-white">
                {previewWord}
              </span>
              {previewTiles >= 2 && (
                <span className="rounded-lg bg-marigold-400 px-2 py-0.5 text-xs font-extrabold text-indigoInk-900">
                  +{scoreForTileCount(previewTiles)}
                </span>
              )}
            </div>
          ) : feedback ? (
            <div
              key={feedback.id}
              className={`animate-pop flex items-center gap-2 rounded-2xl border px-4 py-1.5 text-sm font-bold ${
                feedback.kind === 'valid'
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                  : feedback.kind === 'duplicate-in-my-list'
                    ? 'border-amber-400/45 bg-amber-500/20 text-amber-200'
                    : 'border-lotus-500/45 bg-lotus-500/20 text-rose-200'
              }`}
            >
              {feedback.word && (
                <span className="font-hindi text-base font-extrabold">{feedback.word}</span>
              )}
              <span>{feedback.message}</span>
              {feedback.canFlag && feedback.word && !flaggedSet.has(feedback.word) && (
                <button
                  type="button"
                  onClick={() => handleFlagWord(feedback.word!)}
                  className="pointer-events-auto ml-1 inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-0.5 text-xs font-extrabold text-white"
                >
                  <Flag className="h-3 w-3" />
                  Flag
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-semibold text-parchment-200/55">
              <span>Swipe adjacent aksharas • drag back to undo</span>
              {room.juniorMode && (
                <button
                  type="button"
                  onClick={handleJuniorHint}
                  className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-teal-500/25 px-2.5 py-1 text-[11px] font-bold text-teal-200"
                >
                  <Lightbulb className="h-3 w-3" />
                  Hint
                </button>
              )}
            </div>
          )}
        </div>

        {/* Interactive Swipe Grid */}
        <div className="flex flex-1 items-center justify-center py-1">
          <SwipeBoard
            board={room.board}
            gridSize={room.gridSize}
            disabled={secondsLeft <= 0}
            hintIndices={hintIndices}
            onPathChange={(_, word) => {
              setPreviewWord(word);
              setPreviewTiles(countAksharas(word));
            }}
            onWordCommit={handleWordCommit}
          />
        </div>

        {/* Compact Found Words Tray */}
        <div className="mt-1 rounded-2xl border border-white/10 bg-indigoInk-800/80 px-3 py-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 jaal-scroll">
            {myLocalWords.length === 0 ? (
              <span className="text-xs italic text-parchment-200/45">
                Your found Hindi words will appear here…
              </span>
            ) : (
              myLocalWords.map((word) => (
                <span
                  key={word}
                  className="shrink-0 rounded-xl bg-white/10 px-3 py-1 font-hindi text-sm font-bold text-parchment-50"
                >
                  {word}
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // LOBBY VIEW (Mobile Controller)
  // -------------------------------------------------------------------------
  if (room && room.status === 'lobby') {
    return (
      <div className="bg-jaal-backdrop bg-jaal-pattern safe-pt safe-pb flex h-[100dvh] flex-col overflow-hidden px-3 py-2 text-parchment-50 sm:px-5">
        <header className="flex shrink-0 items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-marigold-400">
              Room {room.code}
            </div>
            <h1 className="font-display text-xl font-extrabold text-white">
              Hi, {me?.nickname ?? 'Player'}!
            </h1>
          </div>
          <PageActions onReturn={handleReturnToLobby} onExit={handleExitGame} />
        </header>
        {pageError && (
          <div className="rounded-xl border border-lotus-500/40 bg-lotus-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
            {pageError}
          </div>
        )}

        <main className="my-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          <div className="shrink-0 rounded-2xl border border-white/10 bg-indigoInk-800/80 p-3 text-center shadow-tv-card">
            <div className="mx-auto mb-1 flex h-10 w-10 items-center justify-center rounded-xl text-lg font-extrabold text-white" style={{ backgroundColor: me?.avatarColor ?? '#F97316' }}>
              {me?.slotNumber ?? 1}
            </div>
            <div className="flex items-center justify-center gap-2">
              <span className="font-display text-lg font-bold text-white">
                Player {me?.slotNumber ?? 1}
              </span>
              {isHost && (
                <span className="inline-flex items-center gap-1 rounded-full bg-marigold-400/20 px-2.5 py-0.5 text-xs font-bold text-marigold-400">
                  <Crown className="h-3.5 w-3.5" />
                  Host
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-parchment-200/75">
              {players.length}/6 players joined • {room.gridSize}×{room.gridSize} • {room.roundDurationSec}s
            </p>

            {me && (
              <button
                type="button"
                onClick={() => togglePlayerReady(room.code, me.id, !me.isReady)}
                className={`mt-2 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  me.isReady
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                    : 'bg-white/10 text-parchment-200'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {me.isReady ? 'Ready!' : 'Tap When Ready'}
              </button>
            )}
          </div>

          {/* Host Controls on Player 1's phone so Fire TV remote isn't needed */}
          {isHost ? (
            <div className="shrink-0 space-y-2 rounded-2xl border border-marigold-400/30 bg-indigoInk-800/80 p-3 shadow-tv-card">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-marigold-400">
                <Crown className="h-4 w-4" />
                Host Controls
              </h2>

              <div className="grid grid-cols-3 gap-2">
                {([90, 120, 180] as RoundDuration[]).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => handleHostSetting({ roundDurationSec: sec })}
                    className={`rounded-lg py-2 text-xs font-extrabold ${
                      room.roundDurationSec === sec
                        ? 'bg-marigold-400 text-indigoInk-900'
                        : 'bg-white/10 text-parchment-100'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {([4, 6] as GridSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => handleHostSetting({ gridSize: sz })}
                    className={`rounded-lg py-2 text-xs font-extrabold ${
                      room.gridSize === sz
                        ? 'bg-peacock-500 text-white'
                        : 'bg-white/10 text-parchment-100'
                    }`}
                  >
                    {sz === 4 ? '4×4 Classic' : '6×6 Challenge'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => handleHostSetting({ juniorMode: !room.juniorMode })}
                className={`flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold ${
                  room.juniorMode
                    ? 'bg-teal-400 text-indigoInk-900'
                    : 'bg-white/10 text-parchment-100'
                }`}
              >
                <Lightbulb className="h-4 w-4" />
                Junior Hints: {room.juniorMode ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={handleHostStart}
                disabled={busyAction || !dict}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-saffron-500 to-marigold-400 py-2.5 font-display text-base font-extrabold text-indigoInk-900 shadow-lg active:scale-[0.98] disabled:opacity-60"
              >
                <Play className="h-5 w-5 fill-current" />
                {busyAction ? 'Starting…' : 'Start Round'}
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-center text-xs text-parchment-200/75">
              Waiting for the host to start Round 1… Watch the TV!
            </div>
          )}
        </main>

        <div className="h-1 shrink-0" />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // POST-ROUND VIEW (Personal Score + Tap-to-Inspect Meanings + Flag Word)
  // -------------------------------------------------------------------------
  return (
    <div className="bg-jaal-backdrop bg-jaal-pattern safe-pt safe-pb flex min-h-[100dvh] flex-col gap-4 px-4 py-5 text-parchment-50">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-marigold-400">
            Round {room?.roundNumber ?? 1} Complete
          </p>
          <h1 className="font-display text-2xl font-extrabold text-white">
            {me?.nickname ?? 'Player'} • #{myRank}
          </h1>
        </div>
        <div className="flex items-center gap-2 rounded-2xl bg-marigold-400/20 px-4 py-2 text-right">
          <Trophy className="h-5 w-5 text-marigold-400" />
          <div>
            <div className="font-display text-xl font-extrabold leading-none text-white">
              {myRevealResult?.totalScore ?? me?.score ?? 0}
            </div>
            <div className="text-[11px] font-bold text-emerald-300">
              +{myRevealResult?.roundScore ?? me?.lastRoundScore ?? 0} this round
            </div>
          </div>
        </div>
        <PageActions onReturn={handleReturnToLobby} onExit={handleExitGame} />
      </header>
      {pageError && (
        <div className="rounded-xl border border-lotus-500/40 bg-lotus-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
          {pageError}
        </div>
      )}

      {/* Host Next Round Button */}
      {isHost && room && (
        <button
          type="button"
          onClick={handleHostStart}
          disabled={busyAction || !dict}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-saffron-500 to-marigold-400 py-3.5 font-display text-lg font-extrabold text-indigoInk-900 shadow-lg active:scale-[0.98]"
        >
          <RotateCcw className="h-5 w-5" />
          {busyAction ? 'Loading Next Board…' : 'Next Round / Play Again'}
        </button>
      )}

      {/* Tabs */}
      <div className="flex gap-2 rounded-2xl bg-indigoInk-800/80 p-1">
        <button
          type="button"
          onClick={() => setRevealTab('mine')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold ${
            revealTab === 'mine'
              ? 'bg-marigold-400 text-indigoInk-900'
              : 'text-parchment-200'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          My Words ({myRevealResult?.words.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setRevealTab('gems')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold ${
            revealTab === 'gems'
              ? 'bg-peacock-500 text-white'
              : 'text-parchment-200'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Missed Gems ({missedGemsRaw.length})
        </button>
      </div>

      {/* Word Cards */}
      <main className="flex-1 space-y-2.5 pb-4">
        {revealTab === 'mine' &&
          (myRevealResult && myRevealResult.words.length > 0 ? (
            myRevealResult.words.map((w) => (
              <WordMeaningCard
                key={w.word}
                word={w.word}
                meaning={getWordMeaning(w.word, meanings)}
                points={w.points}
                aksharaCount={w.aksharaCount}
                isDuplicate={w.isDuplicate}
                compact
              />
            ))
          ) : (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6 text-center text-sm text-parchment-200/70">
              No scored words this round — ready for the next board!
            </div>
          ))}

        {revealTab === 'gems' &&
          missedGemsRaw.map((gem) => (
            <WordMeaningCard
              key={gem.word}
              word={gem.word}
              meaning={getWordMeaning(gem.word, meanings)}
              points={gem.points}
              aksharaCount={gem.aksharaCount}
              badgeLabel="Missed Gem"
              compact
            />
          ))}

        {/* Family Word Check / Flag Escape Hatch */}
        <div className="mt-4 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
            <Flag className="h-3.5 w-3.5" />
            Family Word Check / Flag
          </p>
          <p className="mt-1 text-xs text-parchment-200/75">
            Missing a real Hindi word? Note it here for your family glossary.
          </p>
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!customFlagWord.trim()) return;
              await handleFlagWord(customFlagWord.trim(), customFlagNote.trim());
              setCustomFlagWord('');
              setCustomFlagNote('');
            }}
          >
            <input
              type="text"
              value={customFlagWord}
              onChange={(e) => setCustomFlagWord(e.target.value)}
              placeholder="Devanagari word (e.g. कटोरी)"
              className="rounded-xl border border-white/15 bg-indigoInk-900/80 px-3 py-2 font-hindi text-sm text-white placeholder:text-parchment-200/40 focus:border-amber-400 focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={customFlagNote}
                onChange={(e) => setCustomFlagNote(e.target.value)}
                placeholder="Optional note / meaning"
                className="flex-1 rounded-xl border border-white/15 bg-indigoInk-900/80 px-3 py-2 text-xs text-white placeholder:text-parchment-200/40 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-indigoInk-900"
              >
                Flag
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
