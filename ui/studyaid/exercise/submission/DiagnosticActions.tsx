import { useTranslation } from "react-i18next";
import type { CloseResult } from "studyaid-client/exercise";
import { Button } from "../../../common/Button";
import { useExercise } from "../contracts";
import type { Submission } from "./useSubmission";
import { useWorkQuestion } from "./useWorkQuestion";

/** The diagnostic has no submission: Finish grades the answers, and Skip closes it without evidence, so the course starts
 * from the beginning. */
export function DiagnosticActions({ submission }: { submission: Submission }) {
  const { t } = useTranslation("exercise");
  const question = useWorkQuestion(submission);
  const { detail, frozen } = useExercise();
  const off = frozen || detail.exercise.status !== "in_progress" || submission.running !== null;
  const close = (result: CloseResult) => void submission.send("close", { result, selfAssessment: "right" });
  return (
    <>
      {question.dialog}
      <Button
        className="button button-small"
        disabled={off}
        onClick={() =>
          question.ask({
            title: t("diagnosticActions.skipTitle"),
            description: t("diagnosticActions.skipDescription"),
            confirm: t("diagnosticActions.skip"),
            onConfirm: () => close("abandoned"),
          })
        }
      >
        {t("diagnosticActions.skip")}
      </Button>
      <Button
        className="button button-small button-primary"
        disabled={off}
        pending={question.checking || submission.running !== null}
        onClick={() =>
          void question.check((empty) => ({
            title: t("diagnosticActions.finishTitle"),
            description: empty ? t("diagnosticActions.finishEmpty", { warning: empty }) : t("diagnosticActions.finishDescription"),
            confirm: t("diagnosticActions.finish"),
            onConfirm: () => close("independent"),
          }))
        }
      >
        {submission.running ? t("finish.closing") : t("diagnosticActions.finish")}
      </Button>
    </>
  );
}
