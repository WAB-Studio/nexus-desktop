// The sentence or page the student pasted, cut into tappable words with Intl.Segmenter in the track's language
// (it splits Chinese and Japanese with a dictionary, Russian and German at spaces and hyphens): no language is named
// here. A selection is a run of neighbouring words, up to the lookup's limit.

import { MAX_SELECTED_WORDS } from "studyaid-client/reading";

export interface Token {
  text: string;
  /** Where it starts in the text. */
  start: number;
  /** A word (or a number), as the segmenter tells it: what can be tapped and counted. */
  word: boolean;
}

export function segment(text: string, language: string): Token[] {
  const segmenter = new Intl.Segmenter(language, { granularity: "word" });
  return [...segmenter.segment(text)].map((s) => ({ text: s.segment, start: s.index, word: !!s.isWordLike }));
}

/** A selection: the indices of its first and last word token. */
export interface Selection {
  from: number;
  to: number;
}

const nextWord = (tokens: readonly Token[], i: number, step: 1 | -1) => {
  for (let j = i + step; j >= 0 && j < tokens.length; j += step) if (tokens[j]!.word) return j;
  return -1;
};

/** How many words a selection holds. */
export const selectedWords = (tokens: readonly Token[], s: Selection) => tokens.slice(s.from, s.to + 1).filter((t) => t.word).length;

/**
 * Tapping word `i`: a word next to the selection widens it (up to MAX_SELECTED_WORDS), one of its ends narrows it,
 * the only word clears it, any other word starts a new selection with it.
 */
export function tap(tokens: readonly Token[], s: Selection | null, i: number): Selection | null {
  if (!tokens[i]?.word) return s;
  if (!s) return { from: i, to: i };
  if (i === s.from && i === s.to) return null;
  if (i === s.from) return { from: nextWord(tokens, i, 1), to: s.to };
  if (i === s.to) return { from: s.from, to: nextWord(tokens, i, -1) };
  const room = selectedWords(tokens, s) < MAX_SELECTED_WORDS;
  if (room && i === nextWord(tokens, s.to, 1)) return { from: s.from, to: i };
  if (room && i === nextWord(tokens, s.from, -1)) return { from: i, to: s.to };
  return { from: i, to: i };
}

/** The selection as written in the text, with what stands between its words. */
export const selectionText = (text: string, tokens: readonly Token[], s: Selection) => text.slice(tokens[s.from]!.start, tokens[s.to]!.start + tokens[s.to]!.text.length);

/** The same word wherever it stands, whatever its case: a one-page test marks every occurrence at once. */
export const wordKey = (word: string, language: string) => word.toLocaleLowerCase(language);

/** A one-page test: the page's words, those marked (every occurrence counted) and the distinct words marked. */
export function coverage(tokens: readonly Token[], unknown: ReadonlySet<string>, language: string): { words: number; marked: number; unknown: string[] } {
  const words = tokens.filter((t) => t.word);
  const marked = words.filter((t) => unknown.has(wordKey(t.text, language)));
  return { words: words.length, marked: marked.length, unknown: [...new Set(marked.map((t) => wordKey(t.text, language)))] };
}
