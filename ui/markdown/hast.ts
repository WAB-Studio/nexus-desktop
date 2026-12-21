import type { ExtraProps } from "react-markdown";

export type Element = NonNullable<ExtraProps["node"]>;
export type ElementContent = Element["children"][number];

export const textOf = (node: ElementContent): string =>
  node.type === "text" ? node.value : node.type === "element" ? node.children.map(textOf).join("") : "";

export const classesOf = (node: Element): (string | number)[] =>
  Array.isArray(node.properties.className) ? node.properties.className : [];

/** The code of a `<pre>`'s block and the language it was written with (```mermaid). */
export function fenceOf(pre: Element | undefined): { language: string; code: string } | null {
  const code = pre?.children.find((child): child is Element => child.type === "element" && child.tagName === "code");
  const language = code && classesOf(code).map(String).find((name) => name.startsWith("language-"));
  if (!code || !language) return null;
  return { language: language.slice("language-".length), code: code.children.map(textOf).join("").replace(/\n$/, "") };
}
