import { normalizeDevanagari } from './akshara';
import type { DictionaryBundle, WordMeaning } from './types';

// Minimal built-in emergency fallback if public JSON files fail to fetch
const FALLBACK_SEEDS = [
  'कमल', 'कलम', 'जल', 'नल', 'फल', 'घर', 'मन', 'वन', 'मटर', 'नगर',
  'नमक', 'चमक', 'लहर', 'नहर', 'महल', 'सफल', 'पवन', 'गगन', 'समय', 'नयन',
  'पानी', 'रानी', 'नानी', 'माला', 'ताला', 'तारा', 'राजा', 'बाजा', 'सूरज', 'बादल',
  'चावल', 'सागर', 'पालक', 'बालक', 'किताब', 'सवेरा', 'कोयल', 'पतंग', 'जंगल', 'मोर',
];

let cachedPromise: Promise<DictionaryBundle> | null = null;

function normalizeMeanings(raw: Record<string, WordMeaning>): Record<string, WordMeaning> {
  const out: Record<string, WordMeaning> = {};
  for (const [k, v] of Object.entries(raw)) {
    const nfc = normalizeDevanagari(k);
    if (nfc && v) out[nfc] = v;
  }
  return out;
}

export async function loadDictionary(): Promise<DictionaryBundle> {
  if (cachedPromise) return cachedPromise;

  cachedPromise = (async () => {
    try {
      const [seedsRes, validatorRes, meaningsRes] = await Promise.all([
        fetch('/data/seed-words.json'),
        fetch('/data/validator-words.json'),
        fetch('/data/word-meanings.json'),
      ]);

      const rawSeeds: string[] = seedsRes.ok ? await seedsRes.json() : FALLBACK_SEEDS;
      const rawValidator: string[] = validatorRes.ok ? await validatorRes.json() : FALLBACK_SEEDS;
      const rawMeanings: Record<string, WordMeaning> = meaningsRes.ok
        ? await meaningsRes.json()
        : {};

      const meanings = normalizeMeanings(rawMeanings);
      const seedWords = Array.from(
        new Set(rawSeeds.map((w) => normalizeDevanagari(w)).filter(Boolean)),
      );
      const validatorSet = new Set<string>(
        [...rawValidator, ...seedWords, ...Object.keys(meanings)]
          .map((w) => normalizeDevanagari(w))
          .filter(Boolean),
      );

      return {
        seedWords: seedWords.length > 0 ? seedWords : FALLBACK_SEEDS,
        validatorWords: Array.from(validatorSet),
        validatorSet,
        meanings,
      };
    } catch {
      const seedWords = FALLBACK_SEEDS.map((w) => normalizeDevanagari(w));
      return {
        seedWords,
        validatorWords: seedWords,
        validatorSet: new Set(seedWords),
        meanings: {},
      };
    }
  })();

  return cachedPromise;
}

export function getWordMeaning(
  word: string,
  meanings: Record<string, WordMeaning>,
): WordMeaning | null {
  return meanings[normalizeDevanagari(word)] ?? null;
}

export function hasDictionaryWord(word: string, validatorSet: ReadonlySet<string>): boolean {
  return validatorSet.has(normalizeDevanagari(word));
}
