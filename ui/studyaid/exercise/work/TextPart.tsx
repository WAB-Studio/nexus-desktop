import { useTranslation } from "react-i18next";
import { TextBox } from "../../../common/TextBox";
import { usePartAnswer } from "../../common/FillableTable";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { useExercise } from "../contracts";
import { OpenResult } from "./DiagnosticResults";
import { PartCard, type PartProps } from "./PartCard";

const HAS_FORMULA = /\$[^$]+\$/;

/** A written answer: in its box or, when what it asks has a table with blanks, in the table. */
export function TextPart({ part, onChange, readOnly, typing, result }: PartProps) {
  const { t } = useTranslation("exercise");
  const { detail } = useExercise();
  const write = (final: string) => onChange((part) => ({ ...part, final }));
  const { answer, tableAnswer } = usePartAnswer(part.final, readOnly, write);
  return (
    <PartCard part={part} answer={answer}>
      {part.steps.some((step) => step.trim()) && <StudyMarkdown math text={part.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")} />}
      {!tableAnswer && (
        <TextBox
          grow
          rows={2}
          lang={typing ? detail.targetLanguage! : undefined}
          aria-label={t("work.answerLabel", { part: part.id })}
          placeholder={t("work.answerPlaceholder")}
          value={part.final}
          readOnly={readOnly}
          onChange={(event) => write(event.target.value)}
        />
      )}
      {/* As its formulas look. A diagnostic says nothing of an answer on the way. */}
      {!detail.exercise.diagnostic && !tableAnswer && HAS_FORMULA.test(part.final) && <StudyMarkdown math text={part.final} className="part-drawn" />}
      {result?.kind === "open" && <OpenResult result={result} />}
    </PartCard>
  );
}
