import { useCallback, useEffect, useState } from 'react';
import {
  loadDictionary,
  type DictionaryBundle,
  type FlaggedWord,
  type PlayerState,
  type RoomState,
  type SubmissionState,
  type WordMeaning,
} from '../game';
import {
  fetchRoomBundle,
  fetchSupabaseMeanings,
  getSyncedNowMs,
  subscribeToRoom,
  syncServerClock,
} from '../lib/gameStore';

export function useDictionary(): DictionaryBundle | null {
  const [dict, setDict] = useState<DictionaryBundle | null>(null);

  useEffect(() => {
    let active = true;
    loadDictionary().then((bundle) => {
      if (active) setDict(bundle);
    });
    return () => {
      active = false;
    };
  }, []);

  return dict;
}

export function useRoomLive(roomCode: string | null) {
  const [room, setRoom] = useState<RoomState | null>(null);
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionState[]>([]);
  const [flaggedWords, setFlaggedWords] = useState<FlaggedWord[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(roomCode));
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!roomCode) {
      setRoom(null);
      setPlayers([]);
      setSubmissions([]);
      setFlaggedWords([]);
      setLoading(false);
      return;
    }

    try {
      const snap = await fetchRoomBundle(roomCode);
      if (!snap) {
        setRoom(null);
        setPlayers([]);
        setSubmissions([]);
        setFlaggedWords([]);
        setError(`Room ${roomCode} not found.`);
      } else {
        setRoom(snap.room);
        setPlayers(snap.players);
        setSubmissions(snap.submissions);
        setFlaggedWords(snap.flaggedWords);
        setError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync room state.');
    } finally {
      setLoading(false);
    }
  }, [roomCode]);

  useEffect(() => {
    if (!roomCode) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void syncServerClock();
    void refresh();
    const unsubscribe = subscribeToRoom(roomCode, () => {
      void refresh();
    });

    // Gentle safety poll (every 8s) for Silk/Safari sleeping-tab recovery
    const poll = window.setInterval(() => {
      void refresh();
    }, 8000);

    return () => {
      unsubscribe();
      window.clearInterval(poll);
    };
  }, [roomCode, refresh]);

  return {
    room,
    players,
    submissions,
    flaggedWords,
    loading,
    error,
    refresh,
  };
}

export function useCountdown(endsAt: string | null, active: boolean): number {
  const compute = useCallback(() => {
    if (!endsAt) return 0;
    const ms = new Date(endsAt).getTime() - getSyncedNowMs();
    return Math.max(0, Math.ceil(ms / 1000));
  }, [endsAt]);

  const [secondsLeft, setSecondsLeft] = useState<number>(() => (active ? compute() : 0));

  useEffect(() => {
    if (!active || !endsAt) {
      setSecondsLeft(0);
      return;
    }
    setSecondsLeft(compute());
    const id = window.setInterval(() => {
      setSecondsLeft(compute());
    }, 250);
    return () => window.clearInterval(id);
  }, [active, endsAt, compute]);

  return secondsLeft;
}

/**
 * Optionally merges meanings from Supabase `word_meanings` over the local JSON map
 * for words appearing in a reveal summary.
 */
export function useMergedMeanings(
  baseMeanings: Record<string, WordMeaning>,
  wordsToCheck: readonly string[],
): Record<string, WordMeaning> {
  const [extraMeanings, setExtraMeanings] = useState<Record<string, WordMeaning>>({});

  useEffect(() => {
    if (wordsToCheck.length === 0) return;
    const missing = wordsToCheck.filter((w) => !baseMeanings[w]);
    if (missing.length === 0) return;

    let cancelled = false;
    fetchSupabaseMeanings(missing).then((found) => {
      if (!cancelled && Object.keys(found).length > 0) {
        setExtraMeanings((prev) => ({ ...prev, ...found }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [baseMeanings, wordsToCheck]);

  return Object.keys(extraMeanings).length > 0
    ? { ...baseMeanings, ...extraMeanings }
    : baseMeanings;
}
