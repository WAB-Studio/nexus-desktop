import "./common.css";
import { StudyMarkdown } from "./StudyMarkdown";

/** A formula, or a character Markdown could take for its own. A `$` is no formula's in a price, a shell's variable or a
 * template's `${…}`. */
const FORMULA_OR_MARK = /(\$\$[^$]+\$\$|\$(?![\s{])[^$\n]*[^\s$]\$(?![\w{]))|[!-/:-@[-`{-~]/g;

/** A text that is not Markdown (a card's side, a title), with its formulas drawn in its line and the rest as written. */
export function MathText({ text }: { text: string }) {
  let formulas = 0;
  const escaped = text.replace(FORMULA_OR_MARK, (mark, formula?: string) => (formula ? (formulas++, formula) : `\\${mark}`));
  return formulas ? <StudyMarkdown math className="math-text" text={escaped} /> : text;
}
