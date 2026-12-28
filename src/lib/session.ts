import { sanitizeRoomCode } from '../game';

const PLAYER_SESSION_KEY = 'shabd_jaal_player_session_v1';
const TV_ROOM_KEY = 'shabd_jaal_tv_room_v1';

export interface PlayerSession {
  roomCode: string;
  playerId: string;
  nickname: string;
}

export function loadPlayerSession(roomCode?: string): PlayerSession | null {
  try {
    const raw = localStorage.getItem(PLAYER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlayerSession;
    if (!parsed?.playerId || !parsed?.roomCode) return null;
    if (roomCode && sanitizeRoomCode(parsed.roomCode) !== sanitizeRoomCode(roomCode)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function savePlayerSession(session: PlayerSession): void {
  try {
    localStorage.setItem(
      PLAYER_SESSION_KEY,
      JSON.stringify({
        roomCode: sanitizeRoomCode(session.roomCode),
        playerId: session.playerId,
        nickname: session.nickname.trim().slice(0, 24),
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearPlayerSession(): void {
  try {
    localStorage.removeItem(PLAYER_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadLastTvRoom(): string | null {
  try {
    const raw = localStorage.getItem(TV_ROOM_KEY);
    return raw ? sanitizeRoomCode(raw) : null;
  } catch {
    return null;
  }
}

export function saveLastTvRoom(roomCode: string): void {
  try {
    localStorage.setItem(TV_ROOM_KEY, sanitizeRoomCode(roomCode));
  } catch {
    // Ignore storage errors
  }
}

export function clearLastTvRoom(): void {
  try {
    localStorage.removeItem(TV_ROOM_KEY);
  } catch {
    // Ignore storage errors
  }
}
