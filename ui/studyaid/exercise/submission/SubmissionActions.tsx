// The exercise's one submission: Submit; then Submit revision, or Close without it; the solution behind «…» before
// submitting, and beside once closed.
import eyeIcon from "@fluentui/svg-icons/icons/eye_20_regular.svg?raw";
import sendIcon from "@fluentui/svg-icons/icons/send_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FileContent } from "studyaid-client/api";
import { Button } from "../../../common/Button";
import { Dialog } from "../../../common/Dialog";
import { Icon } from "../../../common/Icon";
import { Menu } from "../../../common/Menu";
import { ActionError } from "../../common/ActionError";
import { api, keys } from "../../data/client";
import { allMet, solutionViewed } from "../../lib/submission";
import { useExercise, useTutor } from "../contracts";
import { CloseDialog } from "./CloseDialog";
import { useExerciseReport } from "./Report";
import "./submission.css";
import type { Submission } from "./useSubmission";
import { useWorkQuestion } from "./useWorkQuestion";

export function SubmissionActions(props: { submission: Submission; minutes: number; onSolution: (files: FileContent[]) => void }) {
  const { submission, minutes } = props;
  const { t } = useTranslation(["exercise", "catalog"]);
  const name = (key: string) => t(`uiLabels.${key}`, { ns: "catalog" });
  const { detail, closed, frozen } = useExercise();
  const tutor = useTutor();
  const queries = useQueryClient();
  const question = useWorkQuestion(submission);
  const report = useExerciseReport();
  const { exercise } = detail;
  const [dialog, setDialog] = useState<"close" | "revise" | "solution" | null>(null);
  const perfect = allMet(detail.submission);
  // Every part came back met: closing is the only step left, so it is offered at once, and once.
  const [offered, setOffered] = useState(false);
  if (perfect && submission.taken === "submission" && !offered) {
    setOffered(true);
    setDialog("close");
  }

  const solution = useMutation({
    mutationFn: () => api.viewSolution(exercise.id, exercise.status === "closed"),
    // Its dialog says it; pressed again later there is none.
    meta: { inlineError: dialog === "solution" },
    onSuccess: ({ files }) => {
      setDialog(null);
      props.onSolution(files);
      void queries.invalidateQueries({ queryKey: keys.exercise(exercise.id), exact: true });
    },
  });
  const again = (
    <Button className="button button-small" disabled={!closed && frozen} pending={solution.isPending} onClick={() => solution.mutate()}>
      <Icon svg={eyeIcon} />
      {name("solution")}
    </Button>
  );
  const openClose = (which: "close" | "revise", label: string, primary = true) => (
    <Button className={`button button-small${primary ? " button-primary" : ""}`} disabled={frozen} onClick={() => setDialog(which)}>
      {name(label)}
    </Button>
  );
  const underWay = (submission.running === "close" || submission.running === "revision") && (
    <Button className="button button-small button-primary" pending>
      {t(submission.running === "close" ? "finish.closing" : "submission.grading")}
    </Button>
  );
  const closing = (dialog === "close" || dialog === "revise") && (
    <CloseDialog
      revise={dialog === "revise"}
      confirm={name(dialog === "revise" ? "submitRevision" : perfect || solutionViewed(detail.events) ? "closeExercise" : "closeWithoutRevising")}
      minutes={minutes}
      submission={submission}
      onClose={() => {
        setDialog(null);
        submission.dismiss();
      }}
      onClosed={() => {
        setDialog(null);
        tutor.show();
      }}
    />
  );

  if (closed) return again;
  if (detail.submission?.state === "feedback")
    return (
      <>
        {underWay ||
          (perfect ? (
            openClose("close", "closeExercise")
          ) : (
            <>
              {openClose("close", "closeWithoutRevising", false)}
              {openClose("revise", "submitRevision")}
            </>
          ))}
        {closing}
      </>
    );
  if (solutionViewed(detail.events))
    return (
      <>
        {again}
        {underWay || openClose("close", "closeExercise")}
        {closing}
      </>
    );

  const grading = detail.submission?.state === "grading" || submission.running === "submission";
  const off = frozen || exercise.status !== "in_progress" || !detail.chatOpen || grading;
  const submit = async () => {
    if (await submission.send("submission", {})) tutor.show();
  };
  return (
    <>
      {question.dialog}
      {report.dialog}
      {report.state}
      <Menu label={t("submission.more")} disabled={off} items={[...(report.item ? [report.item] : []), { label: name("viewSolution"), icon: eyeIcon, onSelect: () => setDialog("solution") }]} />
      {grading ? (
        <Button className="button button-small button-primary" pending>
          {t("submission.grading")}
        </Button>
      ) : (
        <Button
          className="button button-small button-primary"
          disabled={off}
          pending={question.checking}
          onClick={() =>
            void question.check((empty) => ({
              title: t("submission.submitTitle"),
              description: empty ? t("submission.submitEmpty", { warning: empty }) : t("submission.submitDescription"),
              confirm: name("submit"),
              onConfirm: () => void submit(),
            }))
          }
        >
          <Icon svg={sendIcon} />
          {name("submit")}
        </Button>
      )}
      {dialog === "solution" && (
        <Dialog
          title={t("solution.title")}
          description={t("solution.description")}
          onClose={() => {
            setDialog(null);
            solution.reset();
          }}
          actions={
            <>
              <Button className="button" onClick={() => setDialog(null)}>
                {t("solution.keepTrying")}
              </Button>
              <Button className="button button-primary" disabled={frozen} pending={solution.isPending} onClick={() => solution.mutate()}>
                {t("solution.show")}
              </Button>
            </>
          }
        >
          <p className="submission-aside">{t("solution.ask")}</p>
          {solution.error && (
            <ActionError>{solution.error.message}</ActionError>
          )}
        </Dialog>
      )}
    </>
  );
}
