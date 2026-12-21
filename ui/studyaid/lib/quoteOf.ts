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

/** The selected part of the page as Markdown: its code blocks fenced, the rest as text with its paragraphs. */
function markdownOf(node: Node, out: string[]) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out.push(child.textContent ?? "");
    else if (!(child instanceof HTMLElement)) continue;
    else if (child.tagName === "PRE") {
      const code = (child.textContent ?? "").replace(/\n+$/, "");
      const f = fence(code);
      out.push(`\n\n${f}${languageOf(child)}\n${code}\n${f}\n\n`);
    } else if (child.tagName === "BR") out.push("\n");
    else if (child.tagName === "LI") {
      out.push("\n- ");
      markdownOf(child, out);
    } else {
      const block = BLOCKS.test(child.tagName);
      if (block) out.push("\n\n");
      markdownOf(child, out);
      if (block) out.push("\n\n");
    }
  }
}

/**
 * The selected `text` as a quote when the whole selection lies inside one zone; else null. Code keeps being code: a
 * selection inside one code block is quoted as code, in its language, and one that takes in code blocks with the text
 * around them carries them fenced (the tutor reads them as code, and the chat shows them as code).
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
  if ([...zone.querySelectorAll("pre")].some((p) => range.intersectsNode(p))) {
    const out: string[] = [];
    markdownOf(range.cloneContents(), out);
    const markdown = out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text: markdown, source };
  }
  return { text, source };
}
