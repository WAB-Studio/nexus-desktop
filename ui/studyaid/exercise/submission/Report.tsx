// What the student reports as badly posed, a part or the exercise, once each and before submitting: another agent judges
// it while they go on.
import muteIcon from "@fluentui/svg-icons/icons/mic_off_16_regular.svg?raw";
import deafIcon from "@fluentui/svg-icons/icons/speaker_mute_16_regular.svg?raw";
import reportIcon from "@fluentui/svg-icons/icons/error_circle_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAIN_PART } from "studyaid-client/exercise";
import type { FlowInfo } from "studyaid-client/flow";
import type { FlowArgs } from "studyaid-client/flows";
import { Button, Spinner } from "../../../common/Button";
import { useConnected } from "../../data/connection";
import { Dialog } from "../../../common/Dialog";
import { Icon } from "../../../common/Icon";
import { Menu, type MenuItem } from "../../../common/Menu";
import { TextBox } from "../../../common/TextBox";
import { useConfirm } from "../../../common/useConfirm";
import { ActionError } from "../../common/ActionError";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { keys } from "../../data/client";
import { flowValue, useRunningFlows, watchedValue } from "../../data/flows";
import { forgetLists } from "../../data/query";
import { voidedBy } from "../../lib/submission";
import { useExercise } from "../contracts";
import "./submission.css";

const MAX_NOTE = 500;

/** What the part plays cannot be heard on this PC, or what it asks to say cannot be recorded: it is void at once, and
 * nobody reviews it. Of `MAIN_PART`, the whole exercise is, and closes: that is asked first. */
export function Unheard({ part, what }: { part: string; what: "listen" | "say" }) {
  const { t } = useTranslation(["exercise", "catalog", "translation"]);
  const { exercise, submission, reports } = useExercise().detail;
  const queries = useQueryClient();
  const { ask, dialog } = useConfirm();
  const tell = useMutation({
    mutationFn: () => flowValue("part-report", { exerciseId: exercise.id, part, unheard: true }),
    onSuccess: () => Promise.all([forgetLists(queries), queries.invalidateQueries({ queryKey: keys.exercise(exercise.id), exact: true })]),
    meta: { inlineError: true },
  });
  const can = exercise.status === "in_progress" && (exercise.diagnostic || submission?.state === "none") && !voidedBy(reports, part);
  if (!can) return null;
  const name = t(`report.unheard.${what}`);
  const whole = part === MAIN_PART;
  const press = () =>
    whole
      ? ask({ title: name, description: t("studyaid.view.unheardExercise", { ns: "translation" }), confirm: t("uiLabels.closeExercise", { ns: "catalog" }), onConfirm: () => tell.mutate() })
      : tell.mutate();
  return (
    <div className="unheard rise">
      {dialog}
      <Button className="button button-small" pending={tell.isPending} onClick={press}>
        <Icon svg={what === "listen" ? deafIcon : muteIcon} small />
        {name}
      </Button>
      {!whole && <p>{t("report.unheard.hint")}</p>}
      {tell.error && <ActionError>{tell.error.message}</ActionError>}
    </div>
  );
}

/** One report: of `part`, or of the exercise without one. `item`, how it is asked for; none when it no longer can be. */
function useReport(part?: string) {
  const { t } = useTranslation(["exercise", "translation"]);
  const { exercise, submission, reports } = useExercise().detail;
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const said = note.trim();
  const judge = useMutation({
    mutationFn: (id?: string) =>
      id ? watchedValue<"part-report">(id) : flowValue("part-report", { exerciseId: exercise.id, part, note: said || undefined }),
    // It may have left other parts void, or closed the exercise.
    onSuccess: () => Promise.all([forgetLists(queries), queries.invalidateQueries({ queryKey: keys.exercise(exercise.id), exact: true })]),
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
  // Without a submission of its own, a diagnostic: not knowing is an answer there.
  const can = !report && !judge.isPending && exercise.status === "in_progress" && submission?.state === "none";
  const item: MenuItem | null = can ? { label: t(part ? "report.action" : "report.exercise.action"), icon: reportIcon, onSelect: () => setAsking(true) } : null;
  const label = t(part ? "report.note" : "report.exercise.note");
  const dialog = asking && (
    <Dialog
      title={part ? t("report.title", { part }) : t("report.exercise.title")}
      description={t(part ? "report.description" : "report.exercise.description")}
      onClose={() => setAsking(false)}
      actions={
        <>
          <Button className="button" onClick={() => setAsking(false)}>
            {t("common.cancel", { ns: "translation" })}
          </Button>
          <Button
            className="button button-primary"
            disabled={!part && !said}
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
      <TextBox rows={2} grow maxLength={MAX_NOTE} aria-label={label} placeholder={label} value={note} onChange={(event) => setNote(event.target.value)} />
    </Dialog>
  );
  return { report, judging: judge.isPending && !report, error: judge.error, item, dialog };
}

function Reviewing({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <span role="status" className="chip chip-neutral report-judging" title={title}>
      <Spinner />
      {t("studyaid.view.partReviewing")}
    </span>
  );
}

/** At the end of the part's head, in a menu, so it is not one more thing to look at; then, that it is being reviewed
 * and then what the review found, as a label beside the part's name. */
export function ReportPart({ part }: { part: string }) {
  const { t } = useTranslation(["exercise", "catalog", "translation"]);
  const { report, judging, error, item, dialog } = useReport(part);
  const connected = useConnected();
  const voided = voidedBy(useExercise().detail.reports, part);
  if (voided)
    return (
      <span className="chip chip-neutral pop" title={t(`report.verdicts.${voided.verdict}`)}>
        {t("partStatuses.void", { ns: "catalog" })}
      </span>
    );
  if (report)
    return (
      <>
        <span className="chip chip-ok pop" title={t("report.verdicts.stands")}>
          {t("studyaid.view.partStands", { ns: "translation" })}
        </span>
        {report.manual && <StudyMarkdown className="part-manual" text={`[${t("report.manual")}](${report.manual})`} />}
      </>
    );
  if (judging) return <Reviewing title={t("report.judging")} />;
  return (
    <>
      {item && (
        <div className="part-menu">
          <Menu label={t("submission.more")} disabled={!connected} items={[item]} />
        </div>
      )}
      {error && <ActionError>{error.message}</ActionError>}
      {dialog}
    </>
  );
}

/** The report of the exercise, in the menu beside Submit: `item`, to ask for it; `state`, what became of it, beside that menu. */
export function useExerciseReport() {
  const { t } = useTranslation(["exercise", "translation"]);
  const { report, judging, error, item, dialog } = useReport();
  const stands = report?.verdict === "stands";
  const state = report ? (
    <span className={`chip ${stands ? "chip-ok" : "chip-neutral"} pop`} title={t(`report.exercise.${stands ? "stands" : "upheld"}`)}>
      {t(`studyaid.view.${stands ? "exerciseStands" : "exerciseUpheld"}`, { ns: "translation" })}
    </span>
  ) : judging ? (
    <Reviewing title={t("report.exercise.judging")} />
  ) : (
    error && <ActionError>{error.message}</ActionError>
  );
  return { item, state, dialog };
}
