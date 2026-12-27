import { normalizeDevanagari, splitAksharas } from './akshara';

const NEIGHBOR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

export function indexToCoords(index: number, gridSize: number): { row: number; col: number } {
  return {
    row: Math.floor(index / gridSize),
    col: index % gridSize,
  };
}

export function coordsToIndex(row: number, col: number, gridSize: number): number {
  return row * gridSize + col;
}

export function getNeighbors(index: number, gridSize: number): number[] {
  const { row, col } = indexToCoords(index, gridSize);
  const neighbors: number[] = [];
  for (const [dr, dc] of NEIGHBOR_OFFSETS) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < gridSize && nc >= 0 && nc < gridSize) {
      neighbors.push(coordsToIndex(nr, nc, gridSize));
    }
  }
  return neighbors;
}

export function areAdjacent(a: number, b: number, gridSize: number): boolean {
  if (a === b) return false;
  const total = gridSize * gridSize;
  if (a < 0 || b < 0 || a >= total || b >= total) return false;
  const ca = indexToCoords(a, gridSize);
  const cb = indexToCoords(b, gridSize);
  return Math.abs(ca.row - cb.row) <= 1 && Math.abs(ca.col - cb.col) <= 1;
}

export function isValidPath(path: readonly number[], gridSize: number): boolean {
  if (path.length === 0) return false;
  const total = gridSize * gridSize;
  const seen = new Set<number>();

  for (let i = 0; i < path.length; i += 1) {
    const idx = path[i];
    if (!Number.isInteger(idx) || idx < 0 || idx >= total) return false;
    if (seen.has(idx)) return false;
    seen.add(idx);
    if (i > 0 && !areAdjacent(path[i - 1], idx, gridSize)) return false;
  }
  return true;
}

export function buildWordFromPath(board: readonly string[], path: readonly number[]): string {
  let raw = '';
  for (const idx of path) {
    raw += board[idx] ?? '';
  }
  return normalizeDevanagari(raw);
}

/**
 * Find one valid 8-way path for a target word on the board (for junior hints or reveal highlights).
 */
export function findWordPath(
  board: readonly string[],
  word: string,
  gridSize: number,
): number[] | null {
  const target = splitAksharas(word);
  if (target.length < 2) return null;
  const normBoard = board.map((tile) => normalizeDevanagari(tile));
  const total = gridSize * gridSize;

  const visited = new Uint8Array(total);
  const path: number[] = [];

  function dfs(pos: number, step: number): boolean {
    if (normBoard[pos] !== target[step]) return false;
    visited[pos] = 1;
    path.push(pos);
    if (step === target.length - 1) return true;

    for (const next of getNeighbors(pos, gridSize)) {
      if (!visited[next] && dfs(next, step + 1)) {
        return true;
      }
    }

    path.pop();
    visited[pos] = 0;
    return false;
  }

  for (let i = 0; i < total; i += 1) {
    if (dfs(i, 0)) return [...path];
  }
  return null;
}
