// Colours in code, loaded with the first text that has a block of it.
import type { Options } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import "./code.css";

type Plugin = NonNullable<Options["rehypePlugins"]>[number];

/** `plain`: the fences a component draws from their text. */
export const highlight = (plain: string[]): Plugin => [
  rehypeHighlight,
  { detect: true, ignoreMissing: true, plainText: plain },
];
