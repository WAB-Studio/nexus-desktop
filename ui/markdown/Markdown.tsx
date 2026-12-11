import ReactMarkdown, { type Components } from "react-markdown";
import { openLink } from "../api/links";
import "./markdown.css";

// A page never loads inside Nexus's own window: a web or mail link opens in the default browser; a note's
// [[wikilink]] (href `#…`) and anything else only show as links.
const components: Components = {
  a: ({ href, children }) =>
    href && /^(https?:|mailto:)/i.test(href) ? (
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault();
          openLink(href).catch(() => {});
        }}
      >
        {children}
      </a>
    ) : (
      <span className="markdown-link">{children}</span>
    ),
  img: ({ alt }) => <>{alt}</>,
};

// `[[Note]]` and `[[Note|shown]]`, Nodex's links between notes, as Markdown links CommonMark can read.
const wikilinks = (text: string) =>
  text.replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_, target: string, shown?: string) => `[${shown ?? target}](#${encodeURIComponent(target)})`);

/** Markdown as text, headings, lists and code; raw HTML in it is dropped, never rendered. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className ? `markdown ${className}` : "markdown"}>
      <ReactMarkdown skipHtml components={components}>
        {wikilinks(text)}
      </ReactMarkdown>
    </div>
  );
}
