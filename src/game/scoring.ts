import { normalizeDevanagari, scoreForTileCount } from './akshara';
import type { PlayerState, RevealPlayerResult, RoundSummary, SubmissionState } from './types';

/**
 * Deterministic scoring & duplicate-word cancellation mirroring the Postgres
 * `finalize_round` RPC. Used in local fallback mode and unit tests.
 */
export function scoreRoundSubmissions(
  submissions: readonly SubmissionState[],
  players: readonly PlayerState[],
  roomCode: string,
  roundNumber: number,
  finalizedAt = new Date().toISOString(),
): {
  summary: RoundSummary;
  updatedSubmissions: SubmissionState[];
  updatedPlayers: PlayerState[];
} {
  const roundSubs = submissions.filter(
    (s) => s.roomCode === roomCode && s.roundNumber === roundNumber && s.isValid,
  );

  // Deduplicate per player + NFC word just in case
  const uniqueMap = new Map<string, SubmissionState>();
  for (const s of roundSubs) {
    const normWord = normalizeDevanagari(s.word);
    const key = `${s.playerId}::${normWord}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, { ...s, word: normWord });
    }
  }

  const wordPlayers = new Map<string, Set<string>>();
  for (const sub of uniqueMap.values()) {
    let set = wordPlayers.get(sub.word);
    if (!set) {
      set = new Set();
      wordPlayers.set(sub.word, set);
    }
    set.add(sub.playerId);
  }

  const wordCounts: Record<string, number> = {};
  for (const [word, set] of wordPlayers.entries()) {
    wordCounts[word] = set.size;
  }

  const scoredById = new Map<string, SubmissionState>();
  const playerRoundPoints = new Map<string, number>();

  for (const sub of uniqueMap.values()) {
    const isDuplicate = (wordPlayers.get(sub.word)?.size ?? 0) > 1;
    const points = isDuplicate ? 0 : scoreForTileCount(sub.aksharaCount);
    const scored: SubmissionState = { ...sub, isDuplicate, points };
    scoredById.set(sub.id, scored);
    playerRoundPoints.set(sub.playerId, (playerRoundPoints.get(sub.playerId) ?? 0) + points);
  }

  const updatedSubmissions = submissions.map((s) => scoredById.get(s.id) ?? s);

  const updatedPlayers = players.map((p) => {
    if (p.roomCode !== roomCode) return p;
    const roundPts = playerRoundPoints.get(p.id) ?? 0;
    return {
      ...p,
      lastRoundScore: roundPts,
      score: p.score + roundPts,
    };
  });

  const revealPlayers: RevealPlayerResult[] = updatedPlayers
    .filter((p) => p.roomCode === roomCode)
    .map((p) => {
      const words = Array.from(scoredById.values())
        .filter((s) => s.playerId === p.id)
        .sort((a, b) => {
          if (Number(a.isDuplicate) !== Number(b.isDuplicate)) {
            return Number(a.isDuplicate) - Number(b.isDuplicate);
          }
          if (b.points !== a.points) return b.points - a.points;
          if (b.aksharaCount !== a.aksharaCount) return b.aksharaCount - a.aksharaCount;
          return a.word.localeCompare(b.word, 'hi');
        })
        .map((s) => ({
          word: s.word,
          aksharaCount: s.aksharaCount,
          points: s.points,
          isDuplicate: s.isDuplicate,
          isValid: s.isValid,
          path: s.path,
        }));

      return {
        playerId: p.id,
        nickname: p.nickname,
        slotNumber: p.slotNumber,
        avatarColor: p.avatarColor,
        roundScore: p.lastRoundScore,
        totalScore: p.score,
        words,
      };
    })
    .sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.roundScore !== a.roundScore) return b.roundScore - a.roundScore;
      return a.slotNumber - b.slotNumber;
    });

  return {
    summary: {
      roomCode,
      roundNumber,
      finalizedAt,
      players: revealPlayers,
      wordCounts,
    },
    updatedSubmissions,
    updatedPlayers,
  };
}
