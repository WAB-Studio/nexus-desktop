import katex from "katex";
import "katex/dist/katex.min.css";

/** One that can't be read shows as it is written, in red. */
export default function MathPreview({ latex, label }: { latex: string; label: string }) {
  if (!latex.trim()) return null;
  const html = katex.renderToString(latex, { displayMode: true, throwOnError: false, output: "html" });
  return <div className="formula-preview" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}
