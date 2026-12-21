import { classesOf, textOf, type Element, type ElementContent } from "../../markdown/hast";

/** The TeX a KaTeX node was drawn from: its MathML keeps it in an `annotation`. */
const texOf = (node: ElementContent): string | null =>
  node.type !== "element"
    ? null
    : node.tagName === "annotation"
      ? textOf(node)
      : node.children.reduce<string | null>((found, child) => found ?? texOf(child), null);

/**
 * A table cell's text as the statement wrote it: its maths back as `$…$`, not the text of all KaTeX draws (the MathML,
 * its TeX and the drawing), which reads «nnn» for `$n$`.
 */
export const cellText = (node: ElementContent): string => {
  if (node.type !== "element") return textOf(node);
  const tex = classesOf(node).includes("katex") ? texOf(node) : null;
  return tex !== null ? `$${tex.trim()}$` : node.children.map(cellText).join("");
};

const elements = (node: Element, ...tags: string[]) =>
  node.children.filter((child): child is Element => child.type === "element" && tags.includes(child.tagName));

/** The text of each cell of a table, as `read` gives it: its header row and its body rows. */
export function tableCells(table: Element, read: (node: ElementContent) => string): { header: string[]; body: string[][] } {
  const rowsOf = (tag: string) =>
    elements(table, tag)
      .flatMap((section) => elements(section, "tr"))
      .map((row) => elements(row, "td", "th").map(read));
  return { header: rowsOf("thead")[0] ?? [], body: rowsOf("tbody") };
}
