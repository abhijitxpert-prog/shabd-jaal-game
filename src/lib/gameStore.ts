import {
  AVATAR_COLORS,
  generateBoard,
  generateRoomCode,
  MAX_PLAYERS,
  normalizeDevanagari,
  sanitizeRoomCode,
  scoreRoundSubmissions,
  SUBMISSION_GRACE_MS,
  type FlaggedWord,
  type GridSize,
  type PlayerState,
  type RoomState,
  type RoundDuration,
  type RoundSummary,
  type SubmissionState,
  type WordMeaning,
} from '../game';
import { isSupabaseConfigured, supabase } from './supabase';

// ---------------------------------------------------------------------------
// Row Mappers (Supabase snake_case -> App camelCase)
// ---------------------------------------------------------------------------

interface RoomRow {
  code: string;
  status: RoomState['status'];
  grid_size: GridSize;
  round_duration_sec: RoundDuration;
  junior_mode: boolean;
  round_number: number;
  board: string[];
  previous_board: string[];
  seed: string | null;
  ends_at: string | null;
  used_seed_words: string[];
  host_player_id: string | null;
  finalized_round: number;
  round_summary: RoundSummary | null;
  updated_at: string;
}

interface PlayerRow {
  id: string;
  room_code: string;
  nickname: string;
  slot_number: number;
  avatar_color: string;
  is_host: boolean;
  is_ready: boolean;
  score: number;
  last_round_score: number;
  joined_at: string;
  last_seen_at: string;
}

interface SubmissionRow {
  id: string;
  room_code: string;
  round_number: number;
  player_id: string;
  word: string;
  akshara_count: number;
  path: number[];
  points: number;
  is_duplicate: boolean;
  is_valid: boolean;
  created_at: string;
}

interface FlaggedWordRow {
  id: string;
  room_code: string;
  round_number: number;
  player_id: string | null;
  nickname: string | null;
  word: string;
  note: string | null;
  status: FlaggedWord['status'];
  created_at: string;
}

function mapRoom(row: RoomRow): RoomState {
  return {
    code: row.code,
    status: row.status,
    gridSize: row.grid_size,
    roundDurationSec: row.round_duration_sec,
    juniorMode: Boolean(row.junior_mode),
    roundNumber: row.round_number,
    board: Array.isArray(row.board) ? row.board : [],
    previousBoard: Array.isArray(row.previous_board) ? row.previous_board : [],
    seed: row.seed,
    endsAt: row.ends_at,
    usedSeedWords: Array.isArray(row.used_seed_words) ? row.used_seed_words : [],
    hostPlayerId: row.host_player_id,
    finalizedRound: row.finalized_round ?? 0,
    roundSummary: row.round_summary ?? null,
    updatedAt: row.updated_at,
  };
}

function mapPlayer(row: PlayerRow): PlayerState {
  return {
    id: row.id,
    roomCode: row.room_code,
    nickname: row.nickname,
    slotNumber: row.slot_number,
    avatarColor: row.avatar_color,
    isHost: Boolean(row.is_host),
    isReady: Boolean(row.is_ready),
    score: row.score ?? 0,
    lastRoundScore: row.last_round_score ?? 0,
    joinedAt: row.joined_at,
    lastSeenAt: row.last_seen_at,
  };
}

function mapSubmission(row: SubmissionRow): SubmissionState {
  return {
    id: row.id,
    roomCode: row.room_code,
    roundNumber: row.round_number,
    playerId: row.player_id,
    word: normalizeDevanagari(row.word),
    aksharaCount: row.akshara_count,
    path: Array.isArray(row.path) ? row.path : [],
    points: row.points ?? 0,
    isDuplicate: Boolean(row.is_duplicate),
    isValid: Boolean(row.is_valid),
    createdAt: row.created_at,
  };
}

function mapFlagged(row: FlaggedWordRow): FlaggedWord {
  return {
    id: row.id,
    roomCode: row.room_code,
    roundNumber: row.round_number,
    playerId: row.player_id,
    nickname: row.nickname,
    word: normalizeDevanagari(row.word),
    note: row.note,
    status: row.status,
    createdAt: row.created_at,
  };
}

// ---------------------------------------------------------------------------
// Local Demo Fallback Store (BroadcastChannel + localStorage)
// Only active when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set.
// ---------------------------------------------------------------------------

interface LocalRoomSnapshot {
  room: RoomState;
  players: PlayerState[];
  submissions: SubmissionState[];
  flaggedWords: FlaggedWord[];
}

const LOCAL_PREFIX = 'shabd_jaal_local_room_v1:';
const channel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('shabd_jaal_sync_v1') : null;

function readLocalSnapshot(code: string): LocalRoomSnapshot | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_PREFIX}${sanitizeRoomCode(code)}`);
    return raw ? (JSON.parse(raw) as LocalRoomSnapshot) : null;
  } catch {
    return null;
  }
}

function writeLocalSnapshot(snapshot: LocalRoomSnapshot): void {
  const key = `${LOCAL_PREFIX}${snapshot.room.code}`;
  snapshot.room.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
  channel?.postMessage({ type: 'room_update', code: snapshot.room.code });
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ---------------------------------------------------------------------------
// Clock Offset Sync (aligns client countdown with Supabase Postgres time)
// ---------------------------------------------------------------------------

let serverClockOffsetMs = 0;

export async function syncServerClock(): Promise<number> {
  if (!isSupabaseConfigured || !supabase) {
    serverClockOffsetMs = 0;
    return 0;
  }
  try {
    const before = Date.now();
    const { data, error } = await supabase.rpc('get_server_time');
    const after = Date.now();
    if (!error && typeof data === 'string') {
      const serverMs = new Date(data).getTime();
      const midpoint = (before + after) / 2;
      serverClockOffsetMs = serverMs - midpoint;
    }
  } catch {
    // Keep existing offset
  }
  return serverClockOffsetMs;
}

export function getSyncedNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const backendMode: 'supabase' | 'local' = isSupabaseConfigured ? 'supabase' : 'local';

export async function createRoom(options?: {
  gridSize?: GridSize;
  roundDurationSec?: RoundDuration;
  juniorMode?: boolean;
}): Promise<RoomState> {
  const gridSize = options?.gridSize ?? 4;
  const roundDurationSec = options?.roundDurationSec ?? 120;
  const juniorMode = options?.juniorMode ?? false;

  if (isSupabaseConfigured && supabase) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateRoomCode();
      const { data, error } = await supabase
        .from('rooms')
        .insert({
          code,
          status: 'lobby',
          grid_size: gridSize,
          round_duration_sec: roundDurationSec,
          junior_mode: juniorMode,
          round_number: 0,
          board: [],
          previous_board: [],
          used_seed_words: [],
        })
        .select('*')
        .single();

      if (!error && data) {
        return mapRoom(data as RoomRow);
      }
      if (error && error.code !== '23505') {
        throw error;
      }
    }
    throw new Error('Could not allocate a unique room code.');
  }

  // Local fallback
  let code = generateRoomCode();
  while (readLocalSnapshot(code)) {
    code = generateRoomCode();
  }
  const now = new Date().toISOString();
  const room: RoomState = {
    code,
    status: 'lobby',
    gridSize,
    roundDurationSec,
    juniorMode,
    roundNumber: 0,
    board: [],
    previousBoard: [],
    seed: null,
    endsAt: null,
    usedSeedWords: [],
    hostPlayerId: null,
    finalizedRound: 0,
    roundSummary: null,
    updatedAt: now,
  };
  writeLocalSnapshot({ room, players: [], submissions: [], flaggedWords: [] });
  return room;
}

export async function fetchRoomBundle(roomCode: string): Promise<LocalRoomSnapshot | null> {
  const code = sanitizeRoomCode(roomCode);
  if (!code) return null;

  if (isSupabaseConfigured && supabase) {
    const { data: roomData, error: roomErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('code', code)
      .maybeSingle();

    if (roomErr) throw roomErr;
    if (!roomData) return null;

    const room = mapRoom(roomData as RoomRow);

    const [playersRes, subsRes, flagsRes] = await Promise.all([
      supabase
        .from('players')
        .select('*')
        .eq('room_code', code)
        .order('slot_number', { ascending: true }),
      room.roundNumber > 0
        ? supabase
            .from('submissions')
            .select('*')
            .eq('room_code', code)
            .eq('round_number', room.roundNumber)
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('flagged_words')
        .select('*')
        .eq('room_code', code)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    if (playersRes.error) throw playersRes.error;
    if (subsRes.error) throw subsRes.error;
    if (flagsRes.error) throw flagsRes.error;

    return {
      room,
      players: (playersRes.data as PlayerRow[]).map(mapPlayer),
      submissions: ((subsRes.data ?? []) as SubmissionRow[]).map(mapSubmission),
      flaggedWords: ((flagsRes.data ?? []) as FlaggedWordRow[]).map(mapFlagged),
    };
  }

  return readLocalSnapshot(code);
}

export async function updateRoomSettings(
  roomCode: string,
  patch: Partial<Pick<RoomState, 'gridSize' | 'roundDurationSec' | 'juniorMode'>>,
): Promise<RoomState> {
  const code = sanitizeRoomCode(roomCode);

  if (isSupabaseConfigured && supabase) {
    const dbPatch: Record<string, unknown> = {};
    if (patch.gridSize !== undefined) dbPatch.grid_size = patch.gridSize;
    if (patch.roundDurationSec !== undefined) dbPatch.round_duration_sec = patch.roundDurationSec;
    if (patch.juniorMode !== undefined) dbPatch.junior_mode = patch.juniorMode;

    const { data, error } = await supabase
      .from('rooms')
      .update(dbPatch)
      .eq('code', code)
      .select('*')
      .single();

    if (error) throw error;
    return mapRoom(data as RoomRow);
  }

  const snap = readLocalSnapshot(code);
  if (!snap) throw new Error('Room not found');
  if (patch.gridSize !== undefined) snap.room.gridSize = patch.gridSize;
  if (patch.roundDurationSec !== undefined) snap.room.roundDurationSec = patch.roundDurationSec;
  if (patch.juniorMode !== undefined) snap.room.juniorMode = patch.juniorMode;
  writeLocalSnapshot(snap);
  return snap.room;
}

export async function joinRoom(
  roomCode: string,
  nickname: string,
  existingPlayerId?: string | null,
): Promise<PlayerState> {
  const code = sanitizeRoomCode(roomCode);
  const cleanName = nickname.trim().slice(0, 24);
  if (!cleanName) throw new Error('Please enter a nickname.');

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('join_room', {
      p_room_code: code,
      p_nickname: cleanName,
      p_player_id: existingPlayerId ?? null,
    });
    if (error) {
      const msg = error.message ?? '';
      if (msg.includes('ROOM_FULL')) {
        throw Object.assign(new Error('This room already has 6 players.'), { backendError: error });
      }
      if (msg.toLowerCase().includes('not found')) {
        throw Object.assign(
          new Error(`Room ${code} not found. Check the code on the TV screen.`),
          { backendError: error },
        );
      }
      throw Object.assign(new Error(msg || 'Unable to join room.'), { backendError: error });
    }
    return mapPlayer(data as PlayerRow);
  }

  const snap = readLocalSnapshot(code);
  if (!snap) {
    throw new Error(
      `Room ${code} not found (Local Demo Mode — Supabase env vars are not active in this build).`,
    );
  }

  if (existingPlayerId) {
    const existing = snap.players.find((p) => p.id === existingPlayerId);
    if (existing) {
      existing.nickname = cleanName;
      existing.lastSeenAt = new Date().toISOString();
      writeLocalSnapshot(snap);
      return existing;
    }
  }

  const taken = new Set(snap.players.map((p) => p.slotNumber));
  let slot = -1;
  for (let i = 1; i <= MAX_PLAYERS; i += 1) {
    if (!taken.has(i)) {
      slot = i;
      break;
    }
  }
  if (slot === -1) {
    throw new Error('This room already has 6 players.');
  }

  const isHost = !snap.room.hostPlayerId || slot === 1;
  const now = new Date().toISOString();
  const player: PlayerState = {
    id: existingPlayerId ?? makeUuid(),
    roomCode: code,
    nickname: cleanName,
    slotNumber: slot,
    avatarColor: AVATAR_COLORS[slot - 1] ?? AVATAR_COLORS[0],
    isHost,
    isReady: true,
    score: 0,
    lastRoundScore: 0,
    joinedAt: now,
    lastSeenAt: now,
  };
  snap.players.push(player);
  snap.players.sort((a, b) => a.slotNumber - b.slotNumber);
  if (isHost && !snap.room.hostPlayerId) {
    snap.room.hostPlayerId = player.id;
  }
  writeLocalSnapshot(snap);
  return player;
}

export async function togglePlayerReady(
  roomCode: string,
  playerId: string,
  isReady: boolean,
): Promise<void> {
  const code = sanitizeRoomCode(roomCode);
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase
      .from('players')
      .update({ is_ready: isReady, last_seen_at: new Date().toISOString() })
      .eq('id', playerId)
      .eq('room_code', code);
    if (error) throw error;
    return;
  }

  const snap = readLocalSnapshot(code);
  if (!snap) return;
  const player = snap.players.find((p) => p.id === playerId);
  if (player) {
    player.isReady = isReady;
    player.lastSeenAt = new Date().toISOString();
    writeLocalSnapshot(snap);
  }
}

export async function startNewRound(
  room: RoomState,
  seedWords: readonly string[],
  overrides?: { gridSize?: GridSize; roundDurationSec?: RoundDuration; juniorMode?: boolean },
): Promise<RoomState> {
  const nextRoundNumber = room.roundNumber + 1;
  const gridSize = overrides?.gridSize ?? room.gridSize;
  const roundDurationSec = overrides?.roundDurationSec ?? room.roundDurationSec;
  const juniorMode = overrides?.juniorMode ?? room.juniorMode;

  const seed = `${room.code}-R${nextRoundNumber}-${Date.now().toString(36)}`;
  const generated = generateBoard({
    seedWords,
    gridSize,
    seed,
    usedSeedWords: room.usedSeedWords,
    previousBoard: room.board,
  });

  // Cap usedSeedWords history to keep room payload compact while preventing repeats across ~30+ rounds
  const nextUsedSeeds = Array.from(
    new Set([...room.usedSeedWords, ...generated.placedSeedWords]),
  ).slice(-240);

  await syncServerClock();
  const endsAt = new Date(getSyncedNowMs() + roundDurationSec * 1000).toISOString();

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: 'playing',
        grid_size: gridSize,
        round_duration_sec: roundDurationSec,
        junior_mode: juniorMode,
        round_number: nextRoundNumber,
        board: generated.board,
        previous_board: room.board,
        seed: generated.seed,
        ends_at: endsAt,
        used_seed_words: nextUsedSeeds,
        round_summary: null,
      })
      .eq('code', room.code)
      .select('*')
      .single();

    if (error) throw error;
    return mapRoom(data as RoomRow);
  }

  const snap = readLocalSnapshot(room.code);
  if (!snap) throw new Error('Room not found');
  snap.room = {
    ...snap.room,
    status: 'playing',
    gridSize,
    roundDurationSec,
    juniorMode,
    roundNumber: nextRoundNumber,
    board: generated.board,
    previousBoard: room.board,
    seed: generated.seed,
    endsAt,
    usedSeedWords: nextUsedSeeds,
    roundSummary: null,
    updatedAt: new Date().toISOString(),
  };
  writeLocalSnapshot(snap);
  return snap.room;
}

export async function returnToLobby(roomCode: string): Promise<void> {
  const code = sanitizeRoomCode(roomCode);
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase
      .from('rooms')
      .update({ status: 'lobby', ends_at: null })
      .eq('code', code);
    if (error) throw error;
    return;
  }

  const snap = readLocalSnapshot(code);
  if (!snap) return;
  snap.room.status = 'lobby';
  snap.room.endsAt = null;
  writeLocalSnapshot(snap);
}

export async function submitWord(params: {
  roomCode: string;
  roundNumber: number;
  playerId: string;
  word: string;
  aksharaCount: number;
  path: number[];
  endsAt: string | null;
}): Promise<{ ok: boolean; duplicate?: boolean; late?: boolean; error?: string }> {
  const code = sanitizeRoomCode(params.roomCode);
  const normWord = normalizeDevanagari(params.word);

  if (params.endsAt) {
    const deadlineMs = new Date(params.endsAt).getTime() + SUBMISSION_GRACE_MS;
    if (getSyncedNowMs() > deadlineMs) {
      return { ok: false, late: true, error: 'Round already ended.' };
    }
  }

  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from('submissions').insert({
      room_code: code,
      round_number: params.roundNumber,
      player_id: params.playerId,
      word: normWord,
      akshara_count: params.aksharaCount,
      path: params.path,
      is_valid: true,
    });

    if (error) {
      if (error.code === '23505') return { ok: true, duplicate: true };
      if (error.message?.toLowerCase().includes('deadline') || error.message?.includes('not active')) {
        return { ok: false, late: true, error: error.message };
      }
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }

  const snap = readLocalSnapshot(code);
  if (!snap) return { ok: false, error: 'Room not found' };
  if (snap.room.status !== 'playing' || snap.room.roundNumber !== params.roundNumber) {
    return { ok: false, late: true, error: 'Round is not active.' };
  }
  const exists = snap.submissions.some(
    (s) =>
      s.roomCode === code &&
      s.roundNumber === params.roundNumber &&
      s.playerId === params.playerId &&
      s.word === normWord,
  );
  if (exists) return { ok: true, duplicate: true };

  snap.submissions.push({
    id: makeUuid(),
    roomCode: code,
    roundNumber: params.roundNumber,
    playerId: params.playerId,
    word: normWord,
    aksharaCount: params.aksharaCount,
    path: params.path,
    points: 0,
    isDuplicate: false,
    isValid: true,
    createdAt: new Date().toISOString(),
  });
  writeLocalSnapshot(snap);
  return { ok: true };
}

export async function finalizeRound(
  roomCode: string,
  roundNumber: number,
): Promise<RoundSummary | null> {
  const code = sanitizeRoomCode(roomCode);

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('finalize_round', {
      p_room_code: code,
      p_round_number: roundNumber,
    });
    if (error) throw error;
    return data as RoundSummary | null;
  }

  const snap = readLocalSnapshot(code);
  if (!snap) throw new Error('Room not found');
  if (snap.room.roundNumber !== roundNumber) return null;
  if (snap.room.finalizedRound >= roundNumber && snap.room.roundSummary) {
    return snap.room.roundSummary;
  }

  const { summary, updatedSubmissions, updatedPlayers } = scoreRoundSubmissions(
    snap.submissions,
    snap.players,
    code,
    roundNumber,
  );

  snap.submissions = updatedSubmissions;
  snap.players = updatedPlayers;
  snap.room.status = 'reveal';
  snap.room.finalizedRound = roundNumber;
  snap.room.roundSummary = summary;
  writeLocalSnapshot(snap);
  return summary;
}

export async function flagWordForFamilyReview(params: {
  roomCode: string;
  roundNumber: number;
  playerId: string | null;
  nickname: string | null;
  word: string;
  note?: string;
}): Promise<FlaggedWord | null> {
  const code = sanitizeRoomCode(params.roomCode);
  const normWord = normalizeDevanagari(params.word);
  if (!normWord) return null;

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('flagged_words')
      .upsert(
        {
          room_code: code,
          round_number: params.roundNumber,
          player_id: params.playerId,
          nickname: params.nickname,
          word: normWord,
          note: params.note?.trim() || 'Check for family glossary',
          status: 'pending',
        },
        { onConflict: 'room_code,round_number,word' },
      )
      .select('*')
      .single();

    if (error) {
      return null;
    }
    return mapFlagged(data as FlaggedWordRow);
  }

  const snap = readLocalSnapshot(code);
  if (!snap) return null;
  const existing = snap.flaggedWords.find(
    (f) => f.roundNumber === params.roundNumber && f.word === normWord,
  );
  if (existing) return existing;

  const entry: FlaggedWord = {
    id: makeUuid(),
    roomCode: code,
    roundNumber: params.roundNumber,
    playerId: params.playerId,
    nickname: params.nickname,
    word: normWord,
    note: params.note?.trim() || 'Check for family glossary',
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  snap.flaggedWords.unshift(entry);
  writeLocalSnapshot(snap);
  return entry;
}

/**
 * Optionally fetch extra word meanings from Supabase `word_meanings` table
 * and merge over the bundled client JSON map.
 */
export async function fetchSupabaseMeanings(
  words: readonly string[],
): Promise<Record<string, WordMeaning>> {
  if (!isSupabaseConfigured || !supabase || words.length === 0) return {};
  const unique = Array.from(new Set(words.map((w) => normalizeDevanagari(w)).filter(Boolean)));
  if (unique.length === 0) return {};

  try {
    const { data, error } = await supabase
      .from('word_meanings')
      .select('word, transliteration, english_meaning, hindi_synonym, part_of_speech, kid_example')
      .in('word', unique);

    if (error || !data) return {};
    const out: Record<string, WordMeaning> = {};
    for (const row of data) {
      out[normalizeDevanagari(row.word)] = {
        transliteration: row.transliteration,
        english_meaning: row.english_meaning,
        hindi_synonym: row.hindi_synonym ?? undefined,
        part_of_speech: row.part_of_speech ?? undefined,
        kid_example: row.kid_example ?? undefined,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function subscribeToRoom(
  roomCode: string,
  onChange: () => void,
): () => void {
  const code = sanitizeRoomCode(roomCode);

  if (isSupabaseConfigured && supabase) {
    const client = supabase;
    const rtChannel = client
      .channel(`room-live-${code}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `code=eq.${code}` },
        onChange,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${code}` },
        onChange,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'submissions', filter: `room_code=eq.${code}` },
        onChange,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'flagged_words', filter: `room_code=eq.${code}` },
        onChange,
      )
      .subscribe();

    return () => {
      void client.removeChannel(rtChannel);
    };
  }

  const onMessage = (event: MessageEvent) => {
    if (event.data?.type === 'room_update' && event.data?.code === code) {
      onChange();
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === `${LOCAL_PREFIX}${code}`) {
      onChange();
    }
  };
  channel?.addEventListener('message', onMessage);
  window.addEventListener('storage', onStorage);

  return () => {
    channel?.removeEventListener('message', onMessage);
    window.removeEventListener('storage', onStorage);
  };
}
