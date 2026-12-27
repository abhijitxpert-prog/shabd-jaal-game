import { normalizeDevanagari, scoreForTileCount, splitAksharas } from './akshara';
import { getNeighbors } from './adjacency';
import type { MissedGem, SolvedWord, WordMeaning } from './types';

interface TrieNode {
  children: Map<string, TrieNode>;
  word: string | null;
}

function buildAksharaTrie(words: Iterable<string>): TrieNode {
  const root: TrieNode = { children: new Map(), word: null };
  for (const raw of words) {
    const nfc = normalizeDevanagari(raw);
    const tiles = splitAksharas(nfc);
    if (tiles.length < 2) continue;

    let node = root;
    for (const tile of tiles) {
      let next = node.children.get(tile);
      if (!next) {
        next = { children: new Map(), word: null };
        node.children.set(tile, next);
      }
      node = next;
    }
    node.word = nfc;
  }
  return root;
}

interface CachedTrie {
  length: number;
  root: TrieNode;
}

const trieCache = new WeakMap<readonly string[], CachedTrie>();

function getAksharaTrie(validatorWords: Iterable<string>): TrieNode {
  if (Array.isArray(validatorWords)) {
    const cached = trieCache.get(validatorWords);
    if (cached && cached.length === validatorWords.length) {
      return cached.root;
    }
    const root = buildAksharaTrie(validatorWords);
    trieCache.set(validatorWords, { length: validatorWords.length, root });
    return root;
  }
  return buildAksharaTrie(validatorWords);
}

/**
 * Solve the entire Shabd Jaal board using a prefix trie + 8-way DFS.
 * Returns every valid word reachable without cell reuse, sorted highest value first.
 */
export function solveBoard(
  board: readonly string[],
  gridSize: number,
  validatorWords: Iterable<string>,
): SolvedWord[] {
  const total = gridSize * gridSize;
  if (board.length !== total) return [];

  const normBoard = board.map((tile) => normalizeDevanagari(tile));
  const root = getAksharaTrie(validatorWords);
  const visited = new Uint8Array(total);
  const found = new Map<string, SolvedWord>();
  const currentPath: number[] = [];

  function dfs(pos: number, parentNode: TrieNode, depth: number): void {
    const tile = normBoard[pos];
    const nextNode = parentNode.children.get(tile);
    if (!nextNode) return;

    visited[pos] = 1;
    currentPath.push(pos);

    if (nextNode.word && !found.has(nextNode.word)) {
      const aksharas = splitAksharas(nextNode.word);
      found.set(nextNode.word, {
        word: nextNode.word,
        aksharas,
        aksharaCount: aksharas.length,
        points: scoreForTileCount(aksharas.length),
        path: [...currentPath],
      });
    }

    if (nextNode.children.size > 0 && depth < 10) {
      const neighbors = getNeighbors(pos, gridSize);
      for (const nextPos of neighbors) {
        if (!visited[nextPos]) {
          dfs(nextPos, nextNode, depth + 1);
        }
      }
    }

    currentPath.pop();
    visited[pos] = 0;
  }

  for (let i = 0; i < total; i += 1) {
    dfs(i, root, 1);
  }

  return Array.from(found.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.aksharaCount !== a.aksharaCount) return b.aksharaCount - a.aksharaCount;
    return a.word.localeCompare(b.word, 'hi');
  });
}

/**
 * Pick 3–5 high-value "Did You Know / Missed Gems" that nobody found during the round.
 * Strongly prefers words that already have kid-friendly meanings.
 */
export function pickMissedGems(
  solved: readonly SolvedWord[],
  foundWords: Iterable<string>,
  meanings: Record<string, WordMeaning>,
  limit = 5,
): MissedGem[] {
  const foundSet = new Set(Array.from(foundWords, (w) => normalizeDevanagari(w)));

  const missed = solved.filter((entry) => !foundSet.has(entry.word));
  missed.sort((a, b) => {
    const aHasMeaning = meanings[a.word] ? 1 : 0;
    const bHasMeaning = meanings[b.word] ? 1 : 0;
    if (bHasMeaning !== aHasMeaning) return bHasMeaning - aHasMeaning;
    if (b.points !== a.points) return b.points - a.points;
    if (b.aksharaCount !== a.aksharaCount) return b.aksharaCount - a.aksharaCount;
    return a.word.localeCompare(b.word, 'hi');
  });

  return missed.slice(0, limit).map((entry) => ({
    ...entry,
    meaning: meanings[entry.word] ?? null,
  }));
}
