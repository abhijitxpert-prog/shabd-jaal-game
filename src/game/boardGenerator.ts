import { normalizeDevanagari, splitAksharas } from './akshara';
import { getNeighbors } from './adjacency';
import { createRng, shuffle } from './rng';
import type { GridSize } from './types';

/**
 * Weighted common Hindi aksharas for natural filler tiles (Option A: consonant + matra bound).
 * Higher weights appear slightly more often so boards yield plenty of bonus words.
 */
const FILLER_WEIGHTS: ReadonlyArray<readonly [string, number]> = [
  ['क', 8], ['म', 8], ['ल', 8], ['न', 8], ['र', 8], ['त', 7], ['स', 7], ['प', 7],
  ['द', 6], ['ज', 6], ['ब', 6], ['ह', 6], ['ग', 5], ['च', 5], ['व', 5], ['य', 5],
  ['का', 6], ['मा', 6], ['ना', 6], ['रा', 6], ['ला', 6], ['ता', 6], ['सा', 6], ['पा', 5],
  ['दा', 5], ['जा', 5], ['बा', 5], ['हा', 4], ['गा', 4], ['चा', 4], ['वा', 4],
  ['नी', 5], ['री', 5], ['ली', 5], ['ती', 5], ['सी', 5], ['दी', 4], ['की', 4], ['मी', 4], ['जी', 4],
  ['नि', 3], ['कि', 4], ['मि', 4], ['ति', 3], ['सि', 3], ['दि', 3], ['पि', 3], ['हि', 3], ['बि', 3],
  ['ने', 4], ['मे', 4], ['से', 4], ['दे', 4], ['ले', 4], ['के', 4], ['बे', 3], ['ते', 3], ['रे', 3],
  ['सु', 4], ['पु', 3], ['कु', 3], ['मु', 3], ['गु', 3], ['धू', 2], ['फू', 2], ['सू', 2], ['दू', 2],
  ['ख', 3], ['घ', 2], ['थ', 3], ['ध', 3], ['फ', 3], ['भ', 3], ['श', 3], ['ट', 3], ['ड', 3], ['ड़', 3],
  ['अ', 3], ['आ', 3], ['इ', 2], ['ई', 2], ['उ', 2], ['ओ', 2], ['ए', 2],
  ['को', 3], ['मो', 3], ['रो', 3], ['तो', 3], ['सो', 3], ['हो', 2], ['बो', 2],
  ['श', 2], ['ष', 1], ['झ', 1], ['छ', 2], ['ठ', 1], ['ण', 2], ['ज्ञ', 1], ['त्र', 2],
];

const FILLER_POOL: string[] = FILLER_WEIGHTS.flatMap(([tile, weight]) =>
  Array.from({ length: weight }, () => normalizeDevanagari(tile)),
);

export interface BoardGenerationOptions {
  seedWords: readonly string[];
  gridSize: GridSize;
  seed: string;
  usedSeedWords?: readonly string[];
  previousBoard?: readonly string[];
  maxDuplicatePerAkshara?: number;
  maxAttempts?: number;
}

export interface GeneratedBoard {
  board: string[];
  seed: string;
  placedSeedWords: string[];
  overlapRatio: number;
}

function countTiles(cells: ReadonlyArray<string | null>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of cells) {
    if (!c) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return counts;
}

function computeOverlapRatio(boardA: readonly string[], boardB: readonly string[]): number {
  if (!boardA.length || !boardB.length) return 0;
  const setB = new Set(boardB.map((t) => normalizeDevanagari(t)));
  let shared = 0;
  for (const tile of boardA) {
    if (setB.has(normalizeDevanagari(tile))) shared += 1;
  }
  return shared / boardA.length;
}

/**
 * Attempt to embed an akshara array into the grid along a random 8-way walk.
 * Prefers reusing existing matching tiles (authentic Boggle interconnectivity)
 * while respecting the per-akshara duplicate cap.
 */
function tryPlaceWord(
  grid: Array<string | null>,
  aksharas: readonly string[],
  gridSize: number,
  maxDup: number,
  rng: () => number,
): boolean {
  const total = gridSize * gridSize;
  const counts = countTiles(grid);
  const visited = new Uint8Array(total);

  // Build candidate starting positions: matching tiles first, then empty tiles
  const matchingStarts: number[] = [];
  const emptyStarts: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (grid[i] === aksharas[0]) matchingStarts.push(i);
    else if (grid[i] === null) emptyStarts.push(i);
  }

  const starts = [...shuffle(matchingStarts, rng), ...shuffle(emptyStarts, rng)];

  function walk(idx: number, step: number): Array<{ idx: number; added: boolean }> | null {
    const tile = aksharas[step];
    const current = grid[idx];
    let added = false;

    if (current !== null) {
      if (current !== tile) return null;
    } else {
      if ((counts.get(tile) ?? 0) >= maxDup) return null;
      added = true;
    }

    visited[idx] = 1;
    if (added) {
      counts.set(tile, (counts.get(tile) ?? 0) + 1);
    }

    if (step === aksharas.length - 1) {
      return [{ idx, added }];
    }

    const neighbors = shuffle(getNeighbors(idx, gridSize), rng);
    // Slightly prioritize already-matching neighbor cells for denser intersections
    neighbors.sort((a, b) => {
      const aMatch = grid[a] === aksharas[step + 1] ? 1 : 0;
      const bMatch = grid[b] === aksharas[step + 1] ? 1 : 0;
      return bMatch - aMatch;
    });

    for (const next of neighbors) {
      if (visited[next]) continue;
      const rest = walk(next, step + 1);
      if (rest) {
        return [{ idx, added }, ...rest];
      }
    }

    visited[idx] = 0;
    if (added) {
      counts.set(tile, (counts.get(tile) ?? 1) - 1);
    }
    return null;
  }

  for (const start of starts) {
    const placement = walk(start, 0);
    if (placement) {
      placement.forEach((step, idxInWord) => {
        grid[step.idx] = aksharas[idxInWord];
      });
      return true;
    }
  }
  return false;
}

function buildSingleCandidate(
  eligibleSeeds: readonly string[],
  gridSize: GridSize,
  maxDup: number,
  rng: () => number,
): { board: string[]; placedSeedWords: string[] } {
  const total = gridSize * gridSize;
  const grid: Array<string | null> = Array.from({ length: total }, () => null);
  const placedSeedWords: string[] = [];

  const targetSeeds = gridSize === 4 ? 5 : 11;
  const seedCandidates = shuffle(eligibleSeeds, rng);

  // Mix 3-4 akshara seeds first for rich boards, then 2 and 5 akshara words
  const prioritized = [
    ...seedCandidates.filter((w) => {
      const len = splitAksharas(w).length;
      return len >= 3 && len <= 4;
    }),
    ...seedCandidates.filter((w) => splitAksharas(w).length === 5),
    ...seedCandidates.filter((w) => splitAksharas(w).length === 2),
  ];

  for (const word of prioritized) {
    if (placedSeedWords.length >= targetSeeds) break;
    const aksharas = splitAksharas(word);
    if (aksharas.length < 2 || aksharas.length > 5) continue;
    if (tryPlaceWord(grid, aksharas, gridSize, maxDup, rng)) {
      placedSeedWords.push(word);
    }
  }

  // Fill remaining empty cells while respecting duplicate akshara cap
  const counts = countTiles(grid);
  const emptyIndices = shuffle(
    grid.map((_, idx) => idx).filter((idx) => grid[idx] === null),
    rng,
  );

  for (const idx of emptyIndices) {
    let chosen: string | null = null;
    for (let tries = 0; tries < 40; tries += 1) {
      const candidate = FILLER_POOL[Math.floor(rng() * FILLER_POOL.length)];
      if ((counts.get(candidate) ?? 0) < maxDup) {
        chosen = candidate;
        break;
      }
    }
    if (!chosen) {
      // Relax cap by 1 only as an emergency fallback if pool is exhausted
      chosen = FILLER_POOL[Math.floor(rng() * FILLER_POOL.length)];
    }
    grid[idx] = chosen;
    counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
  }

  return {
    board: grid.map((t) => normalizeDevanagari(t ?? 'क')),
    placedSeedWords,
  };
}

/**
 * Generate a seeded Shabd Jaal board with anti-repeat seed history,
 * duplicate akshara cap, and low overlap against the previous round.
 */
export function generateBoard(options: BoardGenerationOptions): GeneratedBoard {
  const {
    seedWords,
    gridSize,
    seed,
    usedSeedWords = [],
    previousBoard = [],
    maxDuplicatePerAkshara = gridSize === 4 ? 2 : 3,
    maxAttempts = 18,
  } = options;

  const usedSet = new Set(usedSeedWords.map((w) => normalizeDevanagari(w)));
  const cleanSeeds = Array.from(
    new Set(
      seedWords
        .map((w) => normalizeDevanagari(w))
        .filter((w) => {
          const len = splitAksharas(w).length;
          return len >= 2 && len <= 5;
        }),
    ),
  );

  let eligibleSeeds = cleanSeeds.filter((w) => !usedSet.has(w));
  // Gracefully recycle seed pool when fewer than 16 unused seeds remain
  if (eligibleSeeds.length < 16) {
    eligibleSeeds = cleanSeeds;
  }

  const rng = createRng(seed);
  const overlapThreshold = gridSize === 4 ? 0.38 : 0.45;

  let bestCandidate: GeneratedBoard | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = buildSingleCandidate(eligibleSeeds, gridSize, maxDuplicatePerAkshara, rng);
    const overlapRatio = computeOverlapRatio(candidate.board, previousBoard);
    const wrapped: GeneratedBoard = {
      board: candidate.board,
      seed,
      placedSeedWords: candidate.placedSeedWords,
      overlapRatio,
    };

    if (
      !bestCandidate ||
      overlapRatio < bestCandidate.overlapRatio - 0.05 ||
      (Math.abs(overlapRatio - bestCandidate.overlapRatio) <= 0.05 &&
        candidate.placedSeedWords.length > bestCandidate.placedSeedWords.length)
    ) {
      bestCandidate = wrapped;
    }

    if (
      candidate.placedSeedWords.length >= (gridSize === 4 ? 4 : 8) &&
      (previousBoard.length === 0 || overlapRatio <= overlapThreshold)
    ) {
      return wrapped;
    }
  }

  return bestCandidate!;
}
