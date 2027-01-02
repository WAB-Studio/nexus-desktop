// The Work tab: the parts of work.json, each a card with the way it is answered (its `input`). Once submitted, a part
// already met is only to read, and the revision changes the rest.
import { useQuery } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { inputMethodFor } from "studyaid-client/input-methods";
import { PART_INPUTS, type PartInput } from "studyaid-client/part-inputs";
import { TABS } from "studyaid-client/views";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { api, keys } from "../../data/client";
import { typingProps, type Typing } from "../../keyboard/typing";
import { grading } from "../../lib/diagnosticResults";
import { voidedBy, locked, partAnchor } from "../../lib/submission";
import { useExercise } from "../contracts";
import { useJsonFile } from "../files";
import { Quotable } from "../Quotable";
import { PartFeedback } from "../submission/PartState";
import { ChoicePart } from "./ChoicePart";
import { CodePart } from "./CodePart";
import { ResultsSummary } from "./DiagnosticResults";
import { DictationPart } from "./DictationPart";
import { FormulaPart } from "./FormulaPart";
import { ImagePart } from "./ImagePart";
import type { PartProps } from "./PartCard";
import { SpeechPart } from "./SpeechPart";
import { TextPart } from "./TextPart";
import { UnknownPart } from "./UnknownPart";
import "./work.css";
import { isKnown, parseWork, type Part, type Work } from "./workFile";

const ANSWERS: Record<PartInput, ComponentType<PartProps>> = {
  math: FormulaPart,
  text: TextPart,
  code: CodePart,
  choice: ChoicePart,
  dictation: DictationPart,
  speech: SpeechPart,
  image: ImagePart,
};
const answerOf = ({ input, language }: Part) =>
  !isKnown(input) ? UnknownPart : PART_INPUTS[input].language && !language ? TextPart : ANSWERS[input];

/** An open answer is graded a moment after the close. */
const GRADING_MS = 3_000;

export default function WorkTab() {
  const { t } = useTranslation("catalog");
  const { value, version, update, error, invalid, refetch } = useJsonFile(TABS.work.file!, parseWork);
  return (
    <Quotable label={t("uiLabels.work")} className="work">
      {error || invalid ? (
        <LoadError message={error?.message ?? invalid!} onRetry={error ? refetch : undefined} />
      ) : value ? (
        <Parts key={version} work={value} update={update} />
      ) : (
        <Skeleton shape="cards" />
      )}
    </Quotable>
  );
}

function Parts({ work: { parts }, update }: { work: Work; update: (change: (work: Work) => Work) => void }) {
  const { t, i18n } = useTranslation("exercise");
  const { detail, closed, frozen } = useExercise();
  const { exercise, submission, targetLanguage, writtenInTarget } = detail;
  const { id, diagnostic } = exercise;
  const results = useQuery({
    queryKey: keys.diagnosticResults(id),
    queryFn: () => api.diagnosticResults(id),
    enabled: !!diagnostic && closed,
    staleTime: Infinity,
    refetchInterval: ({ state }) => (grading(state.data) ? GRADING_MS : false),
  });
  const method = inputMethodFor(targetLanguage, i18n.language);
  // Phonetic typing only where the part is known to be answered in the language: elsewhere it would turn the student's
  // own into its letters. Only the keys where turning sounds into letters is what is practised.
  const typingOf = ({ id, input, typing }: Part): Typing | null => {
    if (!method) return null;
    if (typing === "keys" || (isKnown(input) && PART_INPUTS[input].heard)) return "keys";
    return writtenInTarget?.includes(id) ? "phonetic" : null;
  };

  return (
    <>
      {parts.length === 0 && <p className="view-message">{t("work.noParts")}</p>}
      {diagnostic && closed && <ResultsSummary results={results.data} error={results.error} onRetry={results.refetch} />}
      {parts.map((part, index) => {
        const Answer = answerOf(part);
        const typing = typingOf(part);
        const over = closed || locked(submission, part.id) || !!voidedBy(detail.reports, part.id);
        return (
          <div key={`${part.id}-${index}`} id={partAnchor(part.id)} tabIndex={-1} className="work-part" {...typingProps(typing)}>
            <Answer
              part={part}
              onChange={(change) => {
                if (!over) update((work) => ({ ...work, parts: work.parts.map((one, at) => (at === index ? change(one) : one)) }));
                return !over;
              }}
              over={over}
              readOnly={frozen || over}
              typing={typing}
              result={grading(results.data) ? undefined : results.data?.find((one) => one.part === part.id)}
            />
            <PartFeedback part={part.id} />
          </div>
        );
      })}
      {diagnostic && !closed && (
        <p className="part-hint">
          {t(parts.some(({ input }) => input === "text") ? "work.diagnosticHintOpen" : "work.diagnosticHint", {
            finish: t("diagnosticActions.finish"),
          })}
        </p>
      )}
    </>
  );
}
