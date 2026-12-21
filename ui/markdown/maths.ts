// KaTeX, loaded with the first text that has a formula. One it can't read shows in red, as written.
import type { Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";

export const katex: NonNullable<Options["rehypePlugins"]>[number] = [
  rehypeKatex,
  { throwOnError: false, errorColor: "var(--color-danger)" },
];
export { remarkMath };
