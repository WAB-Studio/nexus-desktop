import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { CardSense } from "studyaid-client/cards";
import type { OtherSense } from "studyaid-client/reading";
import { Button } from "../../common/Button";
import { ActionError } from "../common/ActionError";
import { lookUp, lookupQuery, markSaved, useSense, type Selected } from "./useLookup";
import { SaveWord, WordEntry } from "./WordEntry";

const senseKey = ({ word, number }: CardSense) => `${word}#${number}`;
const keyOf = (other: OtherSense) => ("sense" in other ? senseKey(other.sense) : other.gloss);

/** The entry of what was looked up in its sentence, the other senses it may be, and saving it. */
export function ReadingEntry({ selected }: { selected: Selected }) {
  const { t } = useTranslation("home");
  const queries = useQueryClient();
  const { data, error } = useQuery({ ...lookupQuery(selected), enabled: false });
  const sense = useSense(selected);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The sense that was pressed is now the entry.
    if (sense.isSuccess && document.activeElement === document.body) heading.current?.focus();
  }, [data, sense.isSuccess]);

  const entry = data && "sense" in data ? data : undefined;
  const { text, context, track, sourceId, chapter } = selected;
  return (
    <WordEntry
      headingRef={heading}
      text={text}
      result={data?.result}
      error={error}
      onRetry={() => lookUp(queries, selected)}
      save={
        entry && (
          <SaveWord
            key={senseKey(entry.sense)}
            card={{ text, context, track, ...(sourceId && { book: { sourceId, chapter } }) }}
            saved={entry.result.saved}
            onSaved={() => markSaved(queries, track, entry)}
          />
        )
      }
    >
      {entry && entry.others.length > 0 && (
        <section>
          <h3>{t("reading.otherSenses")}</h3>
          <p className="word-quiet">{t("reading.otherSensesHint")}</p>
          <ul className="reading-senses">
            {entry.others.map((other) => (
              <li key={keyOf(other)}>
                <Button
                  className="link"
                  disabled={sense.isPending}
                  pending={sense.isPending && sense.variables === other}
                  onClick={() => sense.mutate(other)}
                >
                  {"sense" in other ? `${other.lemma}: ${other.meaning}` : other.gloss}
                </Button>
              </li>
            ))}
          </ul>
          {sense.error && (
            <ActionError>{sense.error.message}</ActionError>
          )}
        </section>
      )}
    </WordEntry>
  );
}
