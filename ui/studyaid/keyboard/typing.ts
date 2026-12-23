// How a text box is typed. The keyboard (useKeyboard.tsx) reads it from the box, or from what is around it:
// - `phonetic`: answered in the language: its keys and, once turned on, phonetic typing.
// - `keys`: it practises turning sounds into letters (a dictation), so only the keys: phonetic typing would write the
//   letters for the student.
// - none: not known to be answered in the language (the chat): only the keys, so a Latin letter that is meant stays one.
import i18n from "../i18n";

export type Typing = "phonetic" | "keys";

const ATTRIBUTE = "data-typing";

/** For a text box or what holds it; none for the student's own language. */
export const typingProps = (typing: Typing | null, language?: string | null) => ({
  ...(typing && { [ATTRIBUTE]: typing }),
  ...(typing && language && { lang: language }),
});

export const typingOf = (box: Element) =>
  (box.closest(`[${ATTRIBUTE}]`)?.getAttribute(ATTRIBUTE) ?? null) as Typing | null;

/** The language's name in the student's: `ru-RU` is "ruso" in Spanish. */
export const languageName = (tag: string) =>
  new Intl.DisplayNames([i18n.language], { type: "language" }).of(tag.split("-")[0]) ?? tag;
