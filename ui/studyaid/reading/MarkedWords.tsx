import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { ReadingEntry } from "./ReadingEntry";
import { forgetFailed, lookUp, lookupQuery, type Selected } from "./useLookup";

/** The words marked in this book (or in loose sentences), looked up together once the student is done reading: one after
 * another, going on after one that fails. */
export function MarkedWords({ language, marked, onClear }: { language: string; marked: Selected[]; onClear: () => void }) {
  const { t } = useTranslation("home");
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const queries = useQueryClient();
  const looked = useQueries({ queries: marked.map((word) => ({ ...lookupQuery(word), enabled: false })) });
  // The one being looked up, past the last when all are: one marked then starts at once. It never goes back, so trying a
  // failed one again hides none of the others.
  const [reached, setReached] = useState<number | null>(null);
  let next = reached;
  while (next !== null && next < marked.length && looked[next].status !== "pending") next++;
  if (next !== reached) setReached(next);
  const word = next === null ? undefined : marked[next];
  useEffect(() => {
    if (word) void lookUp(queries, word);
  }, [queries, word]);

  return (
    <section aria-labelledby={id} className="panel reading-marked rise">
      <div className="panel-header">
        <h2 ref={title} tabIndex={-1} id={id}>{t("reading.marked")}</h2>
        <div className="row-actions">
          {reached === null && (
            <Button
              className="button button-small button-primary"
              onClick={() => {
                void forgetFailed(queries);
                setReached(0);
                // This button goes.
                title.current!.focus();
              }}
            >
              {t("reading.lookUpMarked")}
            </Button>
          )}
          <Button className="button button-small button-ghost" onClick={onClear}>
            {t("reading.clearMarked")}
          </Button>
        </div>
      </div>
      <ul className="rise-list">
        {marked.map((word, index) => (
          <li key={`${word.text}\n${word.context}`}>
            <p>
              <span className="reading-word" lang={language}>
                {word.text}
              </span>{" "}
              <span className="word-quiet" lang={language}>
                · {word.context}
              </span>
            </p>
            {next !== null && (index <= next ? <ReadingEntry selected={word} /> : <p className="word-quiet">{t("reading.waiting")}</p>)}
          </li>
        ))}
      </ul>
    </section>
  );
}
