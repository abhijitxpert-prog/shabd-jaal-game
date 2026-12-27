export type GridSize = 4 | 6;
export type RoomStatus = 'lobby' | 'playing' | 'reveal';
export type RoundDuration = 90 | 120 | 180;

export const MAX_PLAYERS = 6;
export const SUBMISSION_GRACE_MS = 3000;
export const MISSING_GLOSS_FALLBACK = 'Valid Hindi word — add to family glossary!';

export const AVATAR_COLORS = [
  '#F97316', // saffron
  '#0D9488', // peacock
  '#E11D48', // lotus
  '#F59E0B', // marigold
  '#6366F1', // indigo
  '#10B981', // emerald
] as const;

export interface WordMeaning {
  transliteration: string;
  english_meaning: string;
  hindi_synonym?: string;
  part_of_speech?: string;
  kid_example?: string;
}

export interface DictionaryBundle {
  seedWords: string[];
  validatorWords: string[];
  validatorSet: Set<string>;
  meanings: Record<string, WordMeaning>;
}

export interface RoomState {
  code: string;
  status: RoomStatus;
  gridSize: GridSize;
  roundDurationSec: RoundDuration;
  juniorMode: boolean;
  roundNumber: number;
  board: string[];
  previousBoard: string[];
  seed: string | null;
  endsAt: string | null;
  usedSeedWords: string[];
  hostPlayerId: string | null;
  finalizedRound: number;
  roundSummary: RoundSummary | null;
  updatedAt: string;
}

export interface PlayerState {
  id: string;
  roomCode: string;
  nickname: string;
  slotNumber: number;
  avatarColor: string;
  isHost: boolean;
  isReady: boolean;
  score: number;
  lastRoundScore: number;
  joinedAt: string;
  lastSeenAt: string;
}

export interface SubmissionState {
  id: string;
  roomCode: string;
  roundNumber: number;
  playerId: string;
  word: string;
  aksharaCount: number;
  path: number[];
  points: number;
  isDuplicate: boolean;
  isValid: boolean;
  createdAt: string;
}

export interface RevealWordResult {
  word: string;
  aksharaCount: number;
  points: number;
  isDuplicate: boolean;
  isValid: boolean;
  path: number[];
}

export interface RevealPlayerResult {
  playerId: string;
  nickname: string;
  slotNumber: number;
  avatarColor: string;
  roundScore: number;
  totalScore: number;
  words: RevealWordResult[];
}

export interface RoundSummary {
  roomCode: string;
  roundNumber: number;
  finalizedAt: string;
  players: RevealPlayerResult[];
  wordCounts: Record<string, number>;
}

export interface FlaggedWord {
  id: string;
  roomCode: string;
  roundNumber: number;
  playerId: string | null;
  nickname: string | null;
  word: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface SolvedWord {
  word: string;
  aksharas: string[];
  aksharaCount: number;
  points: number;
  path: number[];
}

export interface MissedGem extends SolvedWord {
  meaning: WordMeaning | null;
}

export type LocalFeedbackKind =
  | 'valid'
  | 'duplicate-in-my-list'
  | 'too-short'
  | 'not-in-dict'
  | 'round-ended'
  | 'invalid-path';

export interface LocalFeedback {
  kind: LocalFeedbackKind;
  word?: string;
  points?: number;
  message: string;
  canFlag?: boolean;
  id: number;
}
