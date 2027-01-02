import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DueCard } from "studyaid-client/api";
import type { FlowInfo } from "studyaid-client/flow";
import type { FlowArgs } from "studyaid-client/flows";
import { ActionButton, Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { TextBox } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { MathText } from "../common/MathText";
import { keys } from "../data/client";
import { flowValue, useRunningFlows, watchedValue } from "../data/flows";
import type { ApiError } from "../data/server";
import { typingProps } from "../keyboard/typing";
import { SpokenBox } from "../voice/SpokenBox";
import { MOST_RECORDINGS } from "../voice/useMicrophone";
import { secondsSince } from "./secondsSince";

type Judging = FlowArgs<"card-use">;

/** A sentence with the card's word, judged. A first try gone wrong gets what to look at again, never the fix: the
 * student corrects it and checks it once more. */
export function UseCard({ card, onDone }: { card: DueCard; onDone: () => Promise<void> }) {
  const { t } = useTranslation("home");
  const queries = useQueryClient();
  // Out of the component, which goes with its screen: one draft, of the card it says.
  const [draft, setDraft] = useKept<{ card: string; text: string } | null>("studyaid.sentence");
  /** What was recorded of this try; a second one sends its own. */
  const [spoken, setSpoken] = useKept<{ card: string; recordings: string[]; seconds: number } | null>("studyaid.sentence.spoken");
  const [said, setSaid] = useState<string>();
  /** When this try began. */
  const since = useRef(Date.now());
  const judge = useMutation({
    mutationFn: ({ flow, ...sentence }: Judging & { flow?: string }) =>
      flow ? watchedValue<"card-use">(flow) : flowValue("card-use", sentence),
    onSuccess: (answer) => {
      if ("prompt" in answer) setSaid(answer.prompt);
      else setDraft(null);
      setSpoken(null);
      since.current = Date.now();
      // It is already reviewed, or waits for its second try, also for who leaves now.
      void queries.invalidateQueries({ queryKey: keys.cardsDue });
    },
    meta: { inlineError: true },
  });
  const running = useRunningFlows().find(
    (flow): flow is FlowInfo<"card-use"> => flow.flow === "card-use" && (flow.args as Judging).cardId === card.id,
  );
  const { isIdle, mutate } = judge;
  // Left while it was being judged, with another screen or the window closed: its answer is still to come.
  useEffect(() => {
    if (running && isIdle) mutate({ ...running.args, flow: running.id });
  }, [running, isIdle, mutate]);

  const prompt = said ?? card.pending?.prompt;
  const text = (draft?.card === card.id ? draft.text : (judge.variables?.text ?? card.pending?.text)) ?? "";
  const result = judge.data && !("prompt" in judge.data) ? judge.data : undefined;
  const verdict = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The button that had the focus is gone.
    if (result && document.activeElement === document.body) verdict.current!.focus();
  }, [result]);
  const error = judge.error as ApiError | null;

  const mine = spoken?.card === card.id ? spoken : { recordings: [], seconds: 0 };
  const write = (text: string) => setDraft({ card: card.id, text });
  const box = { "aria-label": t("review.sentence"), placeholder: t("review.sentence"), value: text, readOnly: judge.isPending || !!result };
  return (
    <>
      {card.language ? (
        <SpokenBox
          {...box}
          {...typingProps("phonetic")}
          language={card.language}
          place={`use/${card.id}`}
          onChange={write}
          onRecorded={(recording, seconds) =>
            setSpoken({ card: card.id, recordings: [...mine.recordings, recording].slice(-MOST_RECORDINGS), seconds: mine.seconds + seconds })
          }
        />
      ) : (
        <TextBox {...box} onChange={(event) => write(event.target.value)} />
      )}
      {result ? (
        <>
          <div ref={verdict} tabIndex={-1} className="card-verdict rise">
            <p className="card-grade">{t(`review.grades.${result.grade}`)}</p>
            <div lang={card.language}>
              <MathText text={result.corrected} />
            </div>
            <div className="card-hint">
              <MathText text={result.why} />
            </div>
          </div>
          <ActionButton className="button button-primary card-action" action={onDone}>
            {t("review.next")}
          </ActionButton>
        </>
      ) : (
        <>
          {prompt && (
            <div role="status" className="rise">
              <MathText text={prompt} />
            </div>
          )}
          <Button
            className="button button-primary card-action"
            disabled={!text.trim()}
            pending={judge.isPending}
            onClick={() => {
              const { recordings, seconds } = mine;
              mutate({ cardId: card.id, text: text.trim(), seconds: secondsSince(since.current), ...(recordings.length > 0 && { spoken: { recordings, seconds } }) });
            }}
          >
            {t(judge.isPending ? "review.checking" : prompt ? "review.checkAgain" : "review.check")}
          </Button>
          {error && (
            <ActionError>{error.status === 503 ? t("review.checkFailed") : error.message}</ActionError>
          )}
        </>
      )}
    </>
  );
}
