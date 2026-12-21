// Inline <svg> in Markdown (the manual's figures). react-markdown shows raw HTML as text; this rehype plugin draws an
// <svg> instead, kept to drawing elements and without what could run or load anything: no scripts, event handlers,
// styles, links, images or foreignObject. Other raw HTML stays text. This page can call the core: keep the list closed.
import type { ElementContent, RootContent } from "hast";
import { fromHtmlIsomorphic } from "hast-util-from-html-isomorphic";

const DRAWING = new Set(
  ["svg", "g", "defs", "title", "desc", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "marker", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern"],
);
// `class` too: a figure has no styles of its own, and must not take the app's.
const UNSAFE = /^(on|class|href$|xlinkhref$|style$)/i;

/** The node if it is text or a drawing element, with only its safe attributes and children; nothing otherwise. */
function clean(n: RootContent): ElementContent[] {
  if (n.type === "text") return [n];
  if (n.type !== "element" || !DRAWING.has(n.tagName)) return [];
  const properties = Object.fromEntries(Object.entries(n.properties).filter(([k]) => !UNSAFE.test(k)));
  return [{ ...n, properties, children: n.children.flatMap(clean) }];
}

/** Draws each raw <svg> under `parent`; on one line of a paragraph it comes as one raw node per tag, with text between them. */
function draw(parent: { children: RootContent[] }): void {
  const kids = parent.children;
  const out: RootContent[] = [];
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i]!;
    if (n.type === "raw" && /^\s*<svg[\s>]/i.test(n.value)) {
      let html = n.value;
      for (let next = kids[i + 1]; !/<\/svg>\s*$/i.test(html) && (next?.type === "raw" || next?.type === "text"); next = kids[++i + 1]) html += next.value;
      out.push(...fromHtmlIsomorphic(html, { fragment: true }).children.flatMap(clean));
    } else {
      if (n.type === "element") draw(n);
      out.push(n);
    }
  }
  parent.children = out;
}

export const rehypeSvg = () => draw;
