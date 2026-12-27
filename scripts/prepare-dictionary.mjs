#!/usr/bin/env node
/**
 * Offline dictionary preparation & cleaner for Shabd Jaal (शब्द जाल).
 *
 * Usage:
 *   node scripts/prepare-dictionary.mjs
 *   node scripts/prepare-dictionary.mjs --input path/to/raw-words.txt --meanings path/to/meanings.csv
 *   node scripts/prepare-dictionary.mjs --archive E:/workspace/Hindi-Lexicon-Mega-Archive
 *
 * What it does:
 *  1. Normalizes every word to Unicode NFC (.normalize('NFC')).
 *  2. Segments Devanagari aksharas using Intl.Segmenter('hi', { granularity: 'grapheme' }).
 *  3. Filters out non-Devanagari characters, zero-width noise, single-akshara tokens,
 *     and overly long words (> 10 aksharas).
 *  4. Emits cleaned JSON assets into public/data/:
 *     - public/data/seed-words.json (2–5 akshara board-generation seeds)
 *     - public/data/validator-words.json (full sorted validator lexicon)
 *     - public/data/word-meanings.json (NFC-keyed meanings map)
 *  5. Emits optional SQL seed files into supabase/generated/ for importing into
 *     public.hindi_dictionary and public.word_meanings via Supabase SQL Editor.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const OUT_SQL_DIR = path.join(ROOT, 'supabase', 'generated');

const segmenter = new Intl.Segmenter('hi', { granularity: 'grapheme' });

// Devanagari block U+0900–U+097F (excluding danda/digits/punctuation)
const VALID_DEVANAGARI_WORD_RE = /^[\u0904-\u0939\u093C-\u094D\u0950-\u0963\u0971-\u097F\u0901-\u0903]+$/;
const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;

function normalizeWord(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(ZERO_WIDTH_RE, '')
    .trim()
    .normalize('NFC');
}

function splitAksharas(word) {
  const nfc = normalizeWord(word);
  if (!nfc) return [];
  const parts = [];
  for (const seg of segmenter.segment(nfc)) {
    if (seg.segment.trim()) parts.push(seg.segment);
  }
  return parts;
}

function isValidHindiWord(word) {
  const nfc = normalizeWord(word);
  if (!nfc) return false;
  if (!VALID_DEVANAGARI_WORD_RE.test(nfc)) return false;
  const tiles = splitAksharas(nfc);
  if (tiles.length < 2 || tiles.length > 10) return false;
  // Reject words ending with a bare dangling halant/virama
  if (nfc.endsWith('\u094D')) return false;
  return true;
}

function escapeSql(str) {
  return String(str ?? '').replace(/'/g, "''");
}

function parseArgs(argv) {
  const opts = { input: null, archive: null, meanings: null, writeSql: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input' && argv[i + 1]) opts.input = path.resolve(argv[++i]);
    else if (arg === '--archive' && argv[i + 1]) opts.archive = path.resolve(argv[++i]);
    else if (arg === '--meanings' && argv[i + 1]) opts.meanings = path.resolve(argv[++i]);
    else if (arg === '--no-sql') opts.writeSql = false;
  }
  return opts;
}

function loadJsonIfExists(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseSimpleCsvLine(line) {
  const out = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && inQuotes && line[i + 1] === '"') {
      current += '"';
      i += 1;
    } else if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const seedPath = path.join(DATA_DIR, 'seed-words.json');
  const validatorPath = path.join(DATA_DIR, 'validator-words.json');
  const meaningsPath = path.join(DATA_DIR, 'word-meanings.json');

  const existingSeeds = loadJsonIfExists(seedPath, []);
  const existingValidator = loadJsonIfExists(validatorPath, []);
  const existingMeanings = loadJsonIfExists(meaningsPath, {});

  const seedSet = new Set();
  const validatorSet = new Set();
  const meaningsMap = {};

  for (const w of existingSeeds) {
    const nfc = normalizeWord(w);
    if (isValidHindiWord(nfc)) {
      validatorSet.add(nfc);
      const count = splitAksharas(nfc).length;
      if (count >= 2 && count <= 5) seedSet.add(nfc);
    }
  }

  for (const w of existingValidator) {
    const nfc = normalizeWord(w);
    if (isValidHindiWord(nfc)) validatorSet.add(nfc);
  }

  for (const [rawWord, entry] of Object.entries(existingMeanings)) {
    const nfc = normalizeWord(rawWord);
    if (!isValidHindiWord(nfc)) continue;
    validatorSet.add(nfc);
    meaningsMap[nfc] = {
      transliteration: String(entry.transliteration ?? '').trim(),
      english_meaning: String(entry.english_meaning ?? '').trim(),
      hindi_synonym: entry.hindi_synonym ? normalizeWord(entry.hindi_synonym) : undefined,
      part_of_speech: entry.part_of_speech ? String(entry.part_of_speech).trim() : undefined,
      kid_example: entry.kid_example ? normalizeWord(entry.kid_example) : undefined,
    };
  }

  // Optional external raw word list (.txt one word per line, or .json array)
  if (opts.input) {
    if (!fs.existsSync(opts.input)) {
      throw new Error(`Input file not found: ${opts.input}`);
    }
    const raw = fs.readFileSync(opts.input, 'utf8');
    let tokens = [];
    if (opts.input.endsWith('.json')) {
      const parsed = JSON.parse(raw);
      tokens = Array.isArray(parsed) ? parsed : Object.keys(parsed);
    } else {
      tokens = raw.split(/\r?\n|,|\t|\s+/);
    }
    let added = 0;
    for (const tok of tokens) {
      const nfc = normalizeWord(tok);
      if (isValidHindiWord(nfc) && !validatorSet.has(nfc)) {
        validatorSet.add(nfc);
        added += 1;
      }
    }
    console.log(`Imported ${added} new valid words from ${opts.input}`);
  }

  // Optional Hindi-Lexicon-Mega-Archive directory (imports rich JSONL single words into validator only)
  if (opts.archive) {
    const distDir = fs.existsSync(path.join(opts.archive, 'dist'))
      ? path.join(opts.archive, 'dist')
      : opts.archive;
    const jsonlFiles = fs
      .readdirSync(distDir)
      .filter((name) => /^hindi_lexicon_rich_part\d+\.jsonl$/.test(name))
      .sort();
    if (jsonlFiles.length === 0) {
      throw new Error(`No hindi_lexicon_rich_part*.jsonl files found in ${distDir}`);
    }
    let scanned = 0;
    let added = 0;
    for (const fileName of jsonlFiles) {
      const fullPath = path.join(distDir, fileName);
      const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        if (!line.trim()) continue;
        scanned += 1;
        const entry = JSON.parse(line);
        const nfc = normalizeWord(entry.word);
        if (isValidHindiWord(nfc) && !validatorSet.has(nfc)) {
          validatorSet.add(nfc);
          added += 1;
        }
      }
    }
    console.log(`Scanned ${scanned} entries across ${jsonlFiles.length} archive files; added ${added} new validator words from ${distDir}`);
  }

  // Optional meanings CSV: word,transliteration,english_meaning,hindi_synonym,part_of_speech,kid_example
  if (opts.meanings) {
    if (!fs.existsSync(opts.meanings)) {
      throw new Error(`Meanings CSV not found: ${opts.meanings}`);
    }
    const lines = fs.readFileSync(opts.meanings, 'utf8').split(/\r?\n/).filter(Boolean);
    let added = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const cols = parseSimpleCsvLine(lines[i]);
      if (i === 0 && cols[0].toLowerCase().includes('word')) continue;
      const nfc = normalizeWord(cols[0]);
      if (!isValidHindiWord(nfc)) continue;
      validatorSet.add(nfc);
      meaningsMap[nfc] = {
        transliteration: (cols[1] ?? '').trim(),
        english_meaning: (cols[2] ?? '').trim(),
        hindi_synonym: cols[3] ? normalizeWord(cols[3]) : undefined,
        part_of_speech: cols[4] ? cols[4].trim() : undefined,
        kid_example: cols[5] ? normalizeWord(cols[5]) : undefined,
      };
      added += 1;
    }
    console.log(`Imported ${added} meanings from ${opts.meanings}`);
  }

  // If seed-words.json was empty/missing, seed from curated meanings (2–5 aksharas)
  if (seedSet.size === 0) {
    for (const word of Object.keys(meaningsMap)) {
      const count = splitAksharas(word).length;
      if (count >= 2 && count <= 5) seedSet.add(word);
    }
  }

  const collator = new Intl.Collator('hi');
  const sortedSeeds = Array.from(seedSet).sort(collator.compare);
  const sortedValidator = Array.from(validatorSet).sort(collator.compare);
  const sortedMeanings = {};
  for (const key of Object.keys(meaningsMap).sort(collator.compare)) {
    const val = meaningsMap[key];
    sortedMeanings[key] = Object.fromEntries(
      Object.entries(val).filter(([, v]) => v !== undefined && v !== ''),
    );
  }

  fs.writeFileSync(seedPath, `${JSON.stringify(sortedSeeds, null, 2)}\n`, 'utf8');
  const validatorJson =
    sortedValidator.length > 5000
      ? JSON.stringify(sortedValidator)
      : JSON.stringify(sortedValidator, null, 2);
  fs.writeFileSync(validatorPath, `${validatorJson}\n`, 'utf8');
  fs.writeFileSync(meaningsPath, `${JSON.stringify(sortedMeanings, null, 2)}\n`, 'utf8');

  if (opts.writeSql) {
    fs.mkdirSync(OUT_SQL_DIR, { recursive: true });
    const seedSetCheck = new Set(sortedSeeds);
    const BATCH_SIZE = 5000;
    const dictLines = [
      '-- Auto-generated by scripts/prepare-dictionary.mjs',
      '-- Paste into Supabase SQL Editor to load hindi_dictionary.',
    ];
    for (let start = 0; start < sortedValidator.length; start += BATCH_SIZE) {
      const chunk = sortedValidator.slice(start, start + BATCH_SIZE);
      dictLines.push('insert into public.hindi_dictionary (word, akshara_count, is_seed, frequency) values');
      dictLines.push(
        chunk
          .map((w, idx) => {
            const count = splitAksharas(w).length;
            const isSeed = seedSetCheck.has(w) ? 'true' : 'false';
            const suffix = idx === chunk.length - 1 ? '' : ',';
            return `  ('${escapeSql(w)}', ${count}, ${isSeed}, 1)${suffix}`;
          })
          .join('\n'),
      );
      dictLines.push('on conflict (word) do update set is_seed = excluded.is_seed, akshara_count = excluded.akshara_count;');
      dictLines.push('');
    }
    fs.writeFileSync(path.join(OUT_SQL_DIR, 'seed_dictionary.sql'), `${dictLines.join('\n')}`, 'utf8');

    const meaningKeys = Object.keys(sortedMeanings);
    if (meaningKeys.length > 0) {
      const mLines = [
        '-- Auto-generated by scripts/prepare-dictionary.mjs',
        '-- Paste into Supabase SQL Editor to load word_meanings.',
        'insert into public.word_meanings (word, transliteration, english_meaning, hindi_synonym, part_of_speech, kid_example) values',
      ];
      mLines.push(
        meaningKeys
          .map((w, idx) => {
            const m = sortedMeanings[w];
            const suffix = idx === meaningKeys.length - 1 ? '' : ',';
            const syn = m.hindi_synonym ? `'${escapeSql(m.hindi_synonym)}'` : 'null';
            const pos = m.part_of_speech ? `'${escapeSql(m.part_of_speech)}'` : 'null';
            const ex = m.kid_example ? `'${escapeSql(m.kid_example)}'` : 'null';
            return `  ('${escapeSql(w)}', '${escapeSql(m.transliteration)}', '${escapeSql(m.english_meaning)}', ${syn}, ${pos}, ${ex})${suffix}`;
          })
          .join('\n'),
      );
      mLines.push(
        'on conflict (word) do update set transliteration = excluded.transliteration, english_meaning = excluded.english_meaning, hindi_synonym = excluded.hindi_synonym, part_of_speech = excluded.part_of_speech, kid_example = excluded.kid_example;',
      );
      fs.writeFileSync(path.join(OUT_SQL_DIR, 'seed_meanings.sql'), `${mLines.join('\n')}\n`, 'utf8');
    }
  }

  console.log(`Prepared dictionary assets:`);
  console.log(`  - seed-words.json:      ${sortedSeeds.length} words`);
  console.log(`  - validator-words.json: ${sortedValidator.length} words`);
  console.log(`  - word-meanings.json:   ${Object.keys(sortedMeanings).length} meanings`);
  if (opts.writeSql) {
    console.log(`  - SQL files written to supabase/generated/`);
  }
}

main();
