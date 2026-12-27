import { describe, expect, it } from 'vitest';
import {
  areAdjacent,
  countAksharas,
  findWordPath,
  generateBoard,
  isValidPath,
  normalizeDevanagari,
  pickMissedGems,
  scoreForTileCount,
  scoreRoundSubmissions,
  scoreWord,
  solveBoard,
  splitAksharas,
  type PlayerState,
  type SubmissionState,
} from './index';

describe('akshara normalization & segmentation', () => {
  it('normalizes NFD/decomposed nukta & strips zero-width chars to NFC', () => {
    const withZwsp = 'क\u200Bम\u200Cल';
    expect(normalizeDevanagari(withZwsp)).toBe('कमल');

    const nfd = 'ड़'.normalize('NFD');
    expect(normalizeDevanagari(nfd)).toBe('ड़'.normalize('NFC'));
  });

  it('segments consonant + matra + conjunct clusters as Option-A aksharas', () => {
    expect(splitAksharas('कमल')).toEqual(['क', 'म', 'ल']);
    expect(splitAksharas('किताब')).toEqual(['कि', 'ता', 'ब']);
    expect(splitAksharas('चाँद')).toEqual(['चाँ', 'द']);
    expect(splitAksharas('नमस्ते')).toEqual(['न', 'म', 'स्ते']);
    expect(splitAksharas('विज्ञान')).toEqual(['वि', 'ज्ञा', 'न']);
    expect(countAksharas('बाँसुरी')).toBe(3);
  });

  it('follows the agreed scoring curve exactly', () => {
    expect(scoreForTileCount(0)).toBe(0);
    expect(scoreForTileCount(1)).toBe(0);
    expect(scoreForTileCount(2)).toBe(1);
    expect(scoreForTileCount(3)).toBe(2);
    expect(scoreForTileCount(4)).toBe(3);
    expect(scoreForTileCount(5)).toBe(3);
    expect(scoreForTileCount(6)).toBe(4);
    expect(scoreForTileCount(7)).toBe(5);
    expect(scoreForTileCount(8)).toBe(5);
    expect(scoreForTileCount(10)).toBe(5);
    expect(scoreWord('किताब')).toBe(2);
  });
});

describe('8-way adjacency & path rules', () => {
  it('allows orthogonal and diagonal neighbors and rejects distant jumps', () => {
    expect(areAdjacent(0, 1, 4)).toBe(true);
    expect(areAdjacent(0, 4, 4)).toBe(true);
    expect(areAdjacent(0, 5, 4)).toBe(true); // diagonal
    expect(areAdjacent(0, 2, 4)).toBe(false);
    expect(areAdjacent(3, 4, 4)).toBe(false); // row wrap must be false!
    expect(areAdjacent(5, 5, 4)).toBe(false);
  });

  it('strictly forbids reusing any cell', () => {
    expect(isValidPath([0, 1, 5, 6], 4)).toBe(true);
    expect(isValidPath([0, 1, 0], 4)).toBe(false);
    expect(isValidPath([0, 10], 4)).toBe(false);
    expect(isValidPath([-1, 0], 4)).toBe(false);
  });
});

describe('board generator & DFS solver', () => {
  const sampleSeeds = [
    'कमल', 'कलम', 'जल', 'नल', 'फल', 'घर', 'मन', 'वन', 'मटर', 'नगर',
    'नमक', 'चमक', 'लहर', 'नहर', 'महल', 'सफल', 'पवन', 'गगन', 'समय', 'नयन',
    'पानी', 'रानी', 'नानी', 'माला', 'ताला', 'तारा', 'राजा', 'बाजा', 'सूरज', 'बादल',
    'चावल', 'सागर', 'पालक', 'बालक', 'किताब', 'सवेरा', 'कोयल', 'पतंग', 'जंगल', 'मोर',
  ];

  it('generates deterministic 4x4 boards where every placed seed word is solvable', () => {
    const first = generateBoard({
      seedWords: sampleSeeds,
      gridSize: 4,
      seed: 'TEST-ROOM-R1',
    });
    const repeat = generateBoard({
      seedWords: sampleSeeds,
      gridSize: 4,
      seed: 'TEST-ROOM-R1',
    });

    expect(first.board).toHaveLength(16);
    expect(first.board).toEqual(repeat.board);
    expect(first.placedSeedWords.length).toBeGreaterThanOrEqual(3);

    const solved = solveBoard(first.board, 4, sampleSeeds);
    const solvedWords = new Set(solved.map((w) => w.word));

    for (const seedWord of first.placedSeedWords) {
      expect(solvedWords.has(seedWord)).toBe(true);
      const path = findWordPath(first.board, seedWord, 4);
      expect(path).not.toBeNull();
      expect(isValidPath(path!, 4)).toBe(true);
    }
  });

  it('supports 6x6 challenge boards and respects usedSeedWords anti-repeat', () => {
    const round1 = generateBoard({
      seedWords: sampleSeeds,
      gridSize: 6,
      seed: 'CHAL-R1',
    });
    expect(round1.board).toHaveLength(36);

    const round2 = generateBoard({
      seedWords: sampleSeeds,
      gridSize: 6,
      seed: 'CHAL-R2',
      usedSeedWords: round1.placedSeedWords,
      previousBoard: round1.board,
    });

    const overlap = round2.placedSeedWords.filter((w) => round1.placedSeedWords.includes(w));
    expect(overlap).toHaveLength(0);
  });

  it('picks high-value Missed Gems excluding already-found words', () => {
    const board = [
      'क', 'म', 'ल', 'ज',
      'न', 'ग', 'र', 'ल',
      'स', 'म', 'य', 'त',
      'प', 'व', 'न', 'क',
    ];
    const solved = solveBoard(board, 4, ['कमल', 'नगर', 'समय', 'पवन', 'जल']);
    const gems = pickMissedGems(
      solved,
      ['कमल', 'जल'],
      {
        नगर: { transliteration: 'nagar', english_meaning: 'City' },
        समय: { transliteration: 'samay', english_meaning: 'Time' },
      },
      3,
    );

    const gemWords = gems.map((g) => g.word);
    expect(gemWords).not.toContain('कमल');
    expect(gemWords).not.toContain('जल');
    expect(gemWords.slice(0, 2).sort()).toEqual(['नगर', 'समय']);
  });
});

describe('duplicate cancellation scoring', () => {
  it('awards 0 pts to words shared across players and keeps unique scores', () => {
    const players: PlayerState[] = [
      {
        id: 'p1',
        roomCode: 'ABCD',
        nickname: 'Aarav',
        slotNumber: 1,
        avatarColor: '#F97316',
        isHost: true,
        isReady: true,
        score: 2,
        lastRoundScore: 0,
        joinedAt: '',
        lastSeenAt: '',
      },
      {
        id: 'p2',
        roomCode: 'ABCD',
        nickname: 'Diya',
        slotNumber: 2,
        avatarColor: '#0D9488',
        isHost: false,
        isReady: true,
        score: 0,
        lastRoundScore: 0,
        joinedAt: '',
        lastSeenAt: '',
      },
    ];

    const subs: SubmissionState[] = [
      { id: 's1', roomCode: 'ABCD', roundNumber: 1, playerId: 'p1', word: 'कमल', aksharaCount: 3, path: [0, 1, 2], points: 0, isDuplicate: false, isValid: true, createdAt: '' },
      { id: 's2', roomCode: 'ABCD', roundNumber: 1, playerId: 'p1', word: 'किताब', aksharaCount: 3, path: [3, 4, 5], points: 0, isDuplicate: false, isValid: true, createdAt: '' },
      { id: 's3', roomCode: 'ABCD', roundNumber: 1, playerId: 'p2', word: 'कमल', aksharaCount: 3, path: [0, 1, 2], points: 0, isDuplicate: false, isValid: true, createdAt: '' },
      { id: 's4', roomCode: 'ABCD', roundNumber: 1, playerId: 'p2', word: 'जल', aksharaCount: 2, path: [6, 7], points: 0, isDuplicate: false, isValid: true, createdAt: '' },
    ];

    const { summary } = scoreRoundSubmissions(subs, players, 'ABCD', 1);
    const p1 = summary.players.find((p) => p.playerId === 'p1')!;
    const p2 = summary.players.find((p) => p.playerId === 'p2')!;

    expect(summary.wordCounts['कमल']).toBe(2);
    expect(p1.words.find((w) => w.word === 'कमल')?.isDuplicate).toBe(true);
    expect(p1.words.find((w) => w.word === 'कमल')?.points).toBe(0);
    expect(p1.roundScore).toBe(2); // किताब only
    expect(p1.totalScore).toBe(4); // 2 prior + 2 round
    expect(p2.roundScore).toBe(1); // जल only
    expect(p2.totalScore).toBe(1);
  });
});
