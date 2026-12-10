import ReactMarkdown, { type Components } from "react-markdown";
import "./markdown.css";

// A link would load its page inside Nexus's own window: its text shows, underlined, without going anywhere.
const components: Components = {
  a: ({ children }) => <span className="markdown-link">{children}</span>,
  img: ({ alt }) => <>{alt}</>,
};

/** Markdown as text, headings, lists and code; raw HTML in it is dropped, never rendered. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className ? `markdown ${className}` : "markdown"}>
      <ReactMarkdown skipHtml components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
