// Pinyin to characters: the student types a syllable, with its tone number or without, and picks one of its
// characters, most frequent first (pinyin.json, built by build-pinyin.py). Pure, so it is tested alone.

/** Each syllable ("ni", "ni3"; ü is v) and its characters, most frequent first. */
export type Syllables = Record<string, string>;

/** Pinyin as the list keys it: lowercase, ü (or u:) as v, the neutral tone 0 as 5. */
export const normalizePinyin = (input: string) =>
  input
    .toLowerCase()
    .replace(/ü|u:/g, "v")
    .replace(/0/g, "5")
    .replace(/[^a-z1-5']/g, "");

/**
 * The first syllable of what the student typed (the longest the list has, with its tone number if one follows) and
 * what is left after it; an apostrophe separates syllables (xi'an). Null when it starts with no syllable.
 */
export function firstSyllable(input: string, syllables: Syllables): { syllable: string; rest: string } | null {
  const text = normalizePinyin(input).replace(/^'+/, "");
  for (let n = Math.min(text.length, 6); n > 0; n--) {
    const base = text.slice(0, n);
    if (!/^[a-z]+$/.test(base) || !syllables[base]) continue;
    const toned = /[1-5]/.test(text[n] ?? "") ? base + text[n] : base;
    const syllable = syllables[toned] ? toned : base;
    return { syllable, rest: text.slice(syllable.length).replace(/^'+/, "") };
  }
  return null;
}

/** The characters of a syllable, most frequent first, at most `max`. */
export const candidatesOf = (syllable: string, syllables: Syllables, max = 9): string[] => [...(syllables[syllable] ?? "")].slice(0, max);

/** Each word's pinyin without tones ("nihao") and its words, separated by spaces, best first (pinyin-words.json, from CC-CEDICT). */
export type Words = Record<string, string>;

/** A candidate and what it leaves of the typed pinyin (normalized), to go on. */
export interface Candidate {
  text: string;
  rest: string;
}

/**
 * What the student may pick for what they typed: first the words of its longest beginning that is a word (tones and
 * apostrophes ignored, so «ni3hao» and «nihao» give 你好), then the characters of its first syllable.
 */
export function candidatesFor(input: string, syllables: Syllables, words: Words, max = 18): Candidate[] {
  const text = normalizePinyin(input).replace(/^'+/, "");
  const out: Candidate[] = [];
  for (let n = Math.min(text.length, 24); n > 1 && !out.length; n--) {
    const key = text.slice(0, n).replace(/[1-5']/g, "");
    const rest = text.slice(n).replace(/^[1-5]/, "").replace(/^'+/, "");
    // A whole beginning: what follows is empty or starts a syllable (not «nih» of «nihao»).
    if (words[key] && (!rest || firstSyllable(rest, syllables))) for (const w of words[key].split(" ")) out.push({ text: w, rest });
  }
  const first = firstSyllable(text, syllables);
  if (first) for (const c of candidatesOf(first.syllable, syllables, max)) out.push({ text: c, rest: first.rest });
  return out.slice(0, max);
}
