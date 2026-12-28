// A part the student reports as badly posed, once and before submitting: another agent judges it while they go on.
import reportIcon from "@fluentui/svg-icons/icons/error_circle_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ExerciseDetail } from "studyaid-client/api";
import type { FlowArgs } from "studyaid-client/flows";
import { flowValue, watchedValue, type FlowInfo } from "../../../api/studyaid";
import { Button } from "../../../common/Button";
import { Dialog } from "../../../common/Dialog";
import { Menu } from "../../../common/Menu";
import { TextBox } from "../../../common/TextBox";
import { ActionError } from "../../common/ActionError";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { keys } from "../../data/client";
import { useRunningFlows } from "../../data/live";
import { useExercise } from "../contracts";

const MAX_NOTE = 500;

/** At the end of the part's head, in a menu, so it is not one more thing to look at; under it, what the review found. */
export function ReportPart({ part }: { part: string }) {
  const { t } = useTranslation(["exercise", "translation"]);
  const { exercise, submission, reports } = useExercise().detail;
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const judge = useMutation({
    mutationFn: (id?: string) =>
      id ? watchedValue<"part-report">(id) : flowValue("part-report", { exerciseId: exercise.id, part, note: note.trim() || undefined }),
    onSuccess: (report) =>
      queries.setQueryData<ExerciseDetail>(keys.exercise(exercise.id), (detail) => detail && { ...detail, reports: [...detail.reports, report] }),
    meta: { inlineError: true },
  });
  const running = useRunningFlows().find((info): info is FlowInfo<"part-report"> => {
    const args = info.args as FlowArgs<"part-report">;
    return info.flow === "part-report" && args.exerciseId === exercise.id && args.part === part;
  });
  const { isIdle, mutate } = judge;
  // Left while it was being judged, with the window closed: its answer is still to come.
  useEffect(() => {
    if (running && isIdle) mutate(running.id);
  }, [running, isIdle, mutate]);

  const report = reports.find((one) => one.part === part);
  if (report) {
    const found = t(`report.verdicts.${report.verdict}`);
    return <StudyMarkdown className="part-report rise" text={report.manual ? `${found} [${t("report.manual")}](${report.manual})` : found} />;
  }
  // Without a submission of its own, a diagnostic: not knowing is an answer there.
  if (exercise.status !== "in_progress" || submission?.state !== "none") return null;
  return (
    <>
      <div className="part-menu">
        {judge.isPending ? (
          <span role="status">{t("report.judging")}</span>
        ) : (
          <Menu label={t("submission.more")} items={[{ label: t("report.action"), icon: reportIcon, onSelect: () => setAsking(true) }]} />
        )}
      </div>
      {judge.error && <ActionError>{judge.error.message}</ActionError>}
      {asking && (
        <Dialog
          title={t("report.title", { part })}
          description={t("report.description")}
          onClose={() => setAsking(false)}
          actions={
            <>
              <Button className="button" onClick={() => setAsking(false)}>
                {t("common.cancel", { ns: "translation" })}
              </Button>
              <Button
                className="button button-primary"
                onClick={() => {
                  setAsking(false);
                  mutate(undefined);
                }}
              >
                {t("report.send")}
              </Button>
            </>
          }
        >
          <TextBox rows={2} grow maxLength={MAX_NOTE} aria-label={t("report.note")} placeholder={t("report.note")} value={note} onChange={(event) => setNote(event.target.value)} />
        </Dialog>
      )}
    </>
  );
}
