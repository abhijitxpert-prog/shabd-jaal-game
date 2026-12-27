const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
const DEVANAGARI_WORD_RE = /^[\u0904-\u0939\u093C-\u094D\u0950-\u0963\u0971-\u097F\u0901-\u0903]+$/;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>;
};

let cachedSegmenter: SegmenterLike | null | undefined;

function getSegmenter(): SegmenterLike | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      cachedSegmenter = new Intl.Segmenter('hi', { granularity: 'grapheme' });
      return cachedSegmenter;
    }
  } catch {
    // Fallback below for environments without Intl.Segmenter
  }
  cachedSegmenter = null;
  return null;
}

/**
 * Normalize Devanagari text to Unicode NFC and strip invisible control chars.
 */
export function normalizeDevanagari(text: string): string {
  if (!text) return '';
  return text.replace(ZERO_WIDTH_RE, '').trim().normalize('NFC');
}

/**
 * Segment Hindi text into Option-A akshara grapheme clusters
 * (consonant + halant conjuncts + matras + chandrabindu/anusvara bound together).
 */
export function splitAksharas(text: string): string[] {
  const nfc = normalizeDevanagari(text);
  if (!nfc) return [];

  const segmenter = getSegmenter();
  if (segmenter) {
    const out: string[] = [];
    for (const part of segmenter.segment(nfc)) {
      const cleaned = part.segment.trim();
      if (cleaned) out.push(cleaned);
    }
    return out;
  }

  // Defensive fallback regex for Devanagari grapheme clusters
  const fallbackMatches = nfc.match(
    /(?:[\u0904-\u0939\u0958-\u0961](?:\u093C)?(?:\u094D[\u0915-\u0939\u0958-\u0961](?:\u093C)?)*[\u093E-\u094C\u0901-\u0903\u0962-\u0963]*)|./gu,
  );
  return fallbackMatches ? fallbackMatches.filter((s) => s.trim().length > 0) : [];
}

export function countAksharas(word: string): number {
  return splitAksharas(word).length;
}

export function isDevanagariWord(word: string): boolean {
  const nfc = normalizeDevanagari(word);
  if (!nfc || nfc.endsWith('\u094D')) return false;
  return DEVANAGARI_WORD_RE.test(nfc);
}

/**
 * Agreed Shabd Jaal scoring curve:
 * 2 tiles -> 1, 3 tiles -> 2, 4 tiles -> 3, 5 tiles -> 3, 6 tiles -> 4, 7-8+ tiles -> 5.
 */
export function scoreForTileCount(tileCount: number): number {
  if (tileCount <= 1) return 0;
  if (tileCount === 2) return 1;
  if (tileCount === 3) return 2;
  if (tileCount === 4) return 3;
  if (tileCount === 5) return 3;
  if (tileCount === 6) return 4;
  return 5;
}

export function scoreWord(word: string): number {
  return scoreForTileCount(countAksharas(word));
}

/**
 * Generate a human-friendly 4-character room code (no ambiguous 0/O/1/I).
 */
export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    const idx = Math.floor(Math.random() * ROOM_CODE_CHARS.length);
    code += ROOM_CODE_CHARS[idx];
  }
  return code;
}

export function sanitizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}
