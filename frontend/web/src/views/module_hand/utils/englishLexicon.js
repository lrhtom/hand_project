import { HIGH_SCHOOL_WORDS } from '../data/highSchoolVocab.js';

export { HIGH_SCHOOL_WORDS };
export const HIGH_SCHOOL_WORD_SET = new Set(HIGH_SCHOOL_WORDS);

const ASL_CONFUSION_GROUPS = [
  new Set(['a', 's', 'e', 't', 'm', 'n']),
  new Set(['u', 'v', 'r', 'k']),
  new Set(['d', 'i', 'x']),
  new Set(['c', 'o']),
  new Set(['g', 'h']),
  new Set(['p', 'q']),
];

function sameConfusionGroup(a, b) {
  return ASL_CONFUSION_GROUPS.some((group) => group.has(a) && group.has(b));
}

function editCost(a, b) {
  if (a === b) return 0;
  return sameConfusionGroup(a, b) ? 0.5 : 1;
}

function weightedEditDistance(source, target) {
  const m = source.length;
  const n = target.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const sub = dp[i - 1][j - 1] + editCost(source[i - 1], target[j - 1]);
      const del = dp[i - 1][j] + 1;
      const ins = dp[i][j - 1] + 1;
      dp[i][j] = Math.min(sub, del, ins);
    }
  }
  return dp[m][n];
}

export function isHighSchoolWord(word) {
  return typeof word === 'string' && HIGH_SCHOOL_WORD_SET.has(word.trim().toLowerCase());
}

export function searchHighSchoolWords(query, limit = 60) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return HIGH_SCHOOL_WORDS.slice(0, limit);
  const prefixes = [];
  const substrings = [];
  for (const word of HIGH_SCHOOL_WORDS) {
    if (word.startsWith(q)) {
      prefixes.push(word);
    } else if (word.includes(q)) {
      substrings.push(word);
    }
    if (prefixes.length >= limit) break;
  }
  return prefixes.concat(substrings).slice(0, limit);
}

/**
 * Given a fingerspelled letter buffer (e.g. "SCHO" or "HELO"), returns ranked
 * high school vocabulary matches (exact match, prefix completions, and ASL-confusion fuzzy matches).
 */
export function suggestWordsForLetters(buffer, limit = 6) {
  const clean = typeof buffer === 'string' ? buffer.toLowerCase().replace(/[^a-z]/g, '') : '';
  if (!clean) return [];

  const results = [];
  const seen = new Set();

  if (HIGH_SCHOOL_WORD_SET.has(clean)) {
    results.push({ word: clean, matchType: 'exact', distance: 0 });
    seen.add(clean);
  }

  for (const word of HIGH_SCHOOL_WORDS) {
    if (seen.has(word)) continue;
    if (word.startsWith(clean)) {
      results.push({ word, matchType: 'prefix', distance: (word.length - clean.length) * 0.1 });
      seen.add(word);
      if (results.length >= limit) return results;
    }
  }

  if (clean.length >= 3 && results.length < limit) {
    const fuzzy = [];
    for (const word of HIGH_SCHOOL_WORDS) {
      if (seen.has(word)) continue;
      if (Math.abs(word.length - clean.length) > 1) continue;
      const dist = weightedEditDistance(clean, word);
      if (dist <= 1.2) {
        fuzzy.push({ word, matchType: 'fuzzy', distance: dist });
      }
    }
    fuzzy.sort((a, b) => a.distance - b.distance || a.word.localeCompare(b.word));
    for (const entry of fuzzy) {
      results.push(entry);
      seen.add(entry.word);
      if (results.length >= limit) break;
    }
  }

  return results;
}

/**
 * Segments an unspaced uppercase/lowercase fingerspelling stream like "HELLOSCHOOL"
 * into space-separated English words from the high school vocabulary when cleanly separable.
 */
export function segmentFingerspelledStream(stream) {
  const clean = typeof stream === 'string' ? stream.toLowerCase().replace(/[^a-z]/g, '') : '';
  if (!clean) return '';
  if (HIGH_SCHOOL_WORD_SET.has(clean)) return clean;

  const n = clean.length;
  const dp = new Array(n + 1).fill(null);
  dp[0] = { cost: 0, words: [] };

  for (let i = 0; i < n; i++) {
    if (!dp[i]) continue;
    for (let len = 1; len <= 16 && i + len <= n; len++) {
      const slice = clean.slice(i, i + len);
      const valid = HIGH_SCHOOL_WORD_SET.has(slice) && (len > 1 || slice === 'a' || slice === 'i');
      if (!valid) continue;
      // Prefer longer whole words over splitting into tiny 1-2 char fragments
      const stepCost = 1 + (len <= 2 ? 0.5 : 0);
      const nextCost = dp[i].cost + stepCost;
      if (!dp[i + len] || nextCost < dp[i + len].cost) {
        dp[i + len] = { cost: nextCost, words: [...dp[i].words, slice] };
      }
    }
  }

  return dp[n] ? dp[n].words.join(' ') : clean;
}

const IRREGULAR_ROOTS = {
  helping: 'help', helped: 'help', helps: 'help',
  thanking: 'thanks', thanked: 'thanks',
  learning: 'learn', learned: 'learn',
  studying: 'study', studied: 'study', studies: 'study',
  going: 'go', went: 'go', goes: 'go',
  coming: 'come', came: 'come', comes: 'come',
  wanting: 'want', wanted: 'want', wants: 'want',
  needing: 'need', needed: 'need', needs: 'need',
  liking: 'like', liked: 'like', likes: 'like',
  knowing: 'know', knew: 'know', known: 'know', knows: 'know',
  thinking: 'think', thought: 'think', thinks: 'think',
  loving: 'love', loved: 'love', loves: 'love',
  eating: 'eat', ate: 'eat', eats: 'eat',
  drinking: 'drink', drank: 'drink', drinks: 'drink',
  sleeping: 'sleep', slept: 'sleep', sleeps: 'sleep',
  working: 'work', worked: 'work', works: 'work',
  friends: 'friend',
  books: 'book',
  schools: 'school',
  names: 'name',
  questions: 'question',
  good: 'good', better: 'good', best: 'good',
};

export function normalizeWordToSignKey(word) {
  if (typeof word !== 'string') return '';
  const lower = word.toLowerCase();
  if (IRREGULAR_ROOTS[lower]) return IRREGULAR_ROOTS[lower];
  if (lower.endsWith('ies') && lower.length > 4) return lower.slice(0, -3) + 'y';
  if (lower.endsWith('ing') && lower.length > 5) return lower.slice(0, -3);
  if (lower.endsWith('ed') && lower.length > 4) return lower.slice(0, -2);
  if (lower.endsWith('s') && lower.length > 3 && !lower.endsWith('ss')) return lower.slice(0, -1);
  return lower;
}
