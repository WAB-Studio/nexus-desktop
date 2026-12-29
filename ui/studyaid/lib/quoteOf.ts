// What of a zone's selected text goes to the tutor: a zone is an element with `data-quote-label`, its source's first
// part ("Explanation", "Tutor message"), and the closest heading before the selection is the second.

import { fence, type Quote } from "./tutorQuotes";

const HEADINGS = "h1, h2, h3, h4, h5, h6, [data-quote-heading]";

/** The closest heading before the selection, inside the zone. */
function headingBefore(zone: HTMLElement, range: Range): string | null {
  let found: string | null = null;
  for (const h of zone.querySelectorAll<HTMLElement>(HEADINGS)) {
    const after = h.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING;
    if (!after && !h.contains(range.startContainer)) break;
    found = h.textContent?.trim() || found;
  }
  return found;
}

/** A code block's language, from its <code class="language-ruby">; "" without one. */
const languageOf = (pre: Element) => pre.querySelector("code")?.className.match(/language-(\S+)/)?.[1] ?? "";

const BLOCKS = /^(P|DIV|BLOCKQUOTE|H[1-6]|UL|OL|TABLE|TR|SECTION|FIGURE)$/;

/** A formula, whole: one shown on its own line, or one inside the text. */
const FORMULA = ".katex-display, :not(.katex-display) > .katex";

/** A formula as it was written: KaTeX keeps its TeX in an `annotation`, beside all it draws. */
function formulaOf(formula: Element): string {
  const tex = formula.querySelector("annotation")?.textContent?.trim() ?? "";
  return formula.matches(".katex-display") ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex.replace(/\s+/g, " ")}$`;
}

/** The selected part of the page as Markdown: its code blocks fenced, its formulas as TeX, the rest as text with its
 * paragraphs. With `maths`, a `$` of the text is escaped: it is no formula. */
function markdownOf(node: Node, out: string[], maths: boolean) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out.push(maths ? (child.textContent ?? "").replaceAll("$", "\\$$") : (child.textContent ?? ""));
    else if (!(child instanceof HTMLElement)) continue;
    else if (child.matches(".katex-display, .katex")) out.push(formulaOf(child));
    else if (child.tagName === "PRE") {
      const code = (child.textContent ?? "").replace(/\n+$/, "");
      const f = fence(code);
      out.push(`\n\n${f}${languageOf(child)}\n${code}\n${f}\n\n`);
    } else if (child.tagName === "BR") out.push("\n");
    else if (child.tagName === "LI") {
      out.push("\n- ");
      markdownOf(child, out, maths);
    } else {
      const block = BLOCKS.test(child.tagName);
      if (block) out.push("\n\n");
      markdownOf(child, out, maths);
      if (block) out.push("\n\n");
      else if (/^T[DH]$/.test(child.tagName)) out.push("\t");
    }
  }
}

/**
 * The selected `text` as a quote when the whole selection lies inside one zone; else null. Code keeps being code: a
 * selection inside one code block is quoted as code, in its language, and one that takes in code blocks with the text
 * around them carries them fenced (the tutor reads them as code, and the chat shows them as code). A formula goes
 * whole, as its TeX, even when only a piece of it is selected.
 */
export function quoteOf(range: Range, text: string): Quote | null {
  const node = range.commonAncestorContainer;
  const element = node instanceof Element ? node : node.parentElement;
  const zone = element?.closest<HTMLElement>("[data-quote-label]");
  if (!zone) return null;
  const label = zone.dataset.quoteLabel!;
  const heading = headingBefore(zone, range);
  const source = heading ? `${label} · ${heading}` : label;
  const pre = element?.closest("pre");
  if (pre && zone.contains(pre)) return { text, source, language: languageOf(pre) };
  const selected = (what: string) => [...zone.querySelectorAll(what)].filter((found) => range.intersectsNode(found));
  const formulas = selected(FORMULA);
  if (formulas.length || selected("pre").length) {
    const whole = range.cloneRange();
    for (const formula of formulas) {
      if (formula.contains(range.startContainer)) whole.setStartBefore(formula);
      if (formula.contains(range.endContainer)) whole.setEndAfter(formula);
    }
    const out: string[] = [];
    markdownOf(whole.cloneContents(), out, formulas.length > 0);
    const markdown = out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text: markdown, source };
  }
  return { text, source };
}
