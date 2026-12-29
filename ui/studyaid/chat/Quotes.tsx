import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { parseMessage, quotePreview, type Quote } from "../lib/tutorQuotes";
import "./chat.css";

/** The quotes going with the next message, above the box; without any, nothing. */
export function QuoteChips({ quotes, onRemove }: { quotes: readonly Quote[]; onRemove: (index: number) => void }) {
  const { t } = useTranslation("exercise");
  if (quotes.length === 0) return null;
  return (
    <ul className="study-quotes" aria-label={t("tutorPanel.quoted")}>
      {quotes.map(({ source, text }, i) => {
        const remove = t("tutorPanel.removeQuote", { source });
        return (
          <li key={`${i}-${source}`} className="chip chip-neutral study-quote-chip rise">
            <span className="study-quote-preview" title={text}>
              <strong>{source}</strong> · {quotePreview(text)}
            </span>
            <Button className="study-quote-remove" aria-label={remove} title={remove} onClick={() => onRemove(i)}>
              <Icon svg={dismissIcon} small />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/** A Markdown table's header and separator: a table sent from a fillable one (older transcripts). */
const TABLE = /^\|.*\|\s*\n\|[\s:|-]+\|\s*$/m;

/** A code block or a formula; «$5 and $6» is none. */
const DRAWN = /^```|^\$\$$|(?<!\\)\$[^\s$]([^$\n]*[^\s$\\])?\$/m;

/** The student's message as it was written, with each quote it starts with in a box with where it came from, and a table
 * in it drawn as one. */
export function StudentText({ text }: { text: string }) {
  const { quotes, text: rest } = parseMessage(text);
  const written = TABLE.test(rest) ? <StudyMarkdown text={rest} /> : rest;
  if (quotes.length === 0) return written;
  return (
    <>
      {quotes.map(({ source, text, language }, i) => (
        <figure key={i} className="study-quote">
          <figcaption title={source}>{source}</figcaption>
          {language !== undefined ? (
            <pre tabIndex={0}>{text}</pre>
          ) : (
            // Drawn only when it has code or formulas, so they show as such; anything else is shown as it was read.
            <blockquote>{DRAWN.test(text) ? <StudyMarkdown text={text} /> : text}</blockquote>
          )}
        </figure>
      ))}
      {rest && <div>{written}</div>}
    </>
  );
}
