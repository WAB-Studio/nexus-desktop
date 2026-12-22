// The words Whisper was unsure it heard right, marked where they stand in an answer box so the student checks them
// before sending. More words than the grader, the server's, lets pass: that one must not blame the student for the
// recognizer's error, while the box asks them to look, since Whisper writes the form it expects.
import type { Heard, WhisperModel } from "studyaid-client/recordings";

/** Words below this probability are underlined, by the model that heard them: each is sure in its own measure. */
const CHECK_BELOW: Record<WhisperModel, number> = { small: 0.8, medium: 0.8, "large-v3-turbo": 0.7 };

/** A marked word: its place in the box's text (`start` to `end`, exclusive). */
export interface Mark {
  start: number;
  end: number;
}

/** What a word is, without the spaces and the punctuation Whisper leaves on it (" bank." → "bank"). */
const bare = (word: string) => word.trim().replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");

/**
 * The marks of the unsure words of a transcript `text` that starts at `offset` in the box: each word is looked for
 * in the text after the one before it, and one not found there is left unmarked.
 */
export function unsureMarks(text: string, { model, words }: { model: Heard["model"]; words: readonly { word: string; probability: number }[] }, offset: number): Mark[] {
  const marks: Mark[] = [];
  let from = 0;
  for (const w of words) {
    const word = bare(w.word);
    if (!word) continue;
    const at = text.indexOf(word, from);
    if (at < 0) continue;
    from = at + word.length;
    if (w.probability < CHECK_BELOW[model]) marks.push({ start: offset + at, end: offset + at + word.length });
  }
  return marks;
}

/**
 * The marks after the box changed from `before` to `after`: those before the change stay, those after it move with
 * it, and one the change touched goes (the student looked at that word).
 */
export function shiftMarks(marks: readonly Mark[], before: string, after: string): Mark[] {
  if (before === after) return [...marks];
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  const changedEnd = before.length - suffix;
  const delta = after.length - before.length;
  return marks.flatMap((m) => (m.end <= prefix ? [m] : m.start >= changedEnd ? [{ start: m.start + delta, end: m.end + delta }] : []));
}
