// What the student has to know of the exercise, in lines under its header: it is closed, it did not start, a submission
// was cut, or some of their work is not on the server.
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { ExerciseDetail } from "studyaid-client/api";
import { STATEMENT_TABLES_FILE, TABS, tabLabelKey, type Tab } from "studyaid-client/views";
import { resolveFile, unsavedError, type UnsavedFile } from "../../api/studyaidSaves";
import { ActionButton, Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { useExercise } from "./contracts";
import { ConflictDialog } from "./ConflictDialog";
import { fileQuery } from "./files";
import type { Submission } from "./submission/useSubmission";
import type { Start } from "./useStart";

type Tone = "ok" | "warning" | "danger";

const Notice = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <div className={`exercise-notice exercise-notice-${tone} rise`} role={tone === "ok" ? undefined : "alert"}>
    {children}
  </div>
);

export function Notices({ start, submission, unsaved }: { start: Start; submission: Submission; unsaved: UnsavedFile[] }) {
  // Where the focus waits when the line it was in goes.
  const place = useRef<HTMLDivElement>(null);
  const onGone = () => place.current?.focus();
  return (
    <div ref={place} tabIndex={-1} className="exercise-notices">
      {useExercise().closed && <Closed />}
      {start.failed && <NotStarted error={start.failed} onStart={start.start} />}
      {submission.failed && <NotSubmitted failed={submission.failed} taken={submission.taken} onDismiss={() => (onGone(), submission.dismiss())} />}
      <Unsaved files={unsaved} onResolved={onGone} />
    </div>
  );
}

function Closed() {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { detail } = useExercise();
  const summary = useSummary(detail);
  return (
    <Notice tone="ok">
      <p>{summary ? t("closedBanner.withSummary", { summary }) : t("closedBanner.title")}</p>
      <Link className="button button-small" to="/">
        {t("page.backArrow")}
      </Link>
    </Notice>
  );
}

/** How it went: a diagnostic's score, or the close's result, what the student felt and the time. */
function useSummary({ exercise, events }: ExerciseDetail) {
  const { t } = useTranslation(["exercise", "catalog"]);
  if (exercise.diagnostic) {
    const grades = new Map(events.flatMap((event) => (event.type === "part_graded" ? [[event.data.part, event.data.value] as const] : [])));
    return t("closedBanner.diagnostic", { right: [...grades.values()].filter((value) => value >= 1).length, total: grades.size });
  }
  const close = events.findLast((event) => event.type === "exercise_closed")?.data;
  if (!close) return "";
  const { result, selfAssessment, minutes, activeMinutes } = close;
  return [
    t(`closeResultsShort.${result}`, { ns: "catalog", defaultValue: result }),
    t("closedBanner.felt", { assessment: t(`selfAssessmentsShort.${selfAssessment}`, { ns: "catalog", defaultValue: selfAssessment }) }),
    activeMinutes === undefined ? t("closedBanner.minutes", { minutes }) : t("closedBanner.workMinutes", { active: activeMinutes }),
  ].join(" · ");
}

function NotStarted({ error, onStart }: { error: Error; onStart: () => Promise<void> }) {
  const { t } = useTranslation("exercise");
  return (
    <Notice tone="danger">
      <p>
        {t("page.notStarted")} {error.message}
      </p>
      <ActionButton className="button button-small" action={onStart}>
        {t("page.start")}
      </ActionButton>
    </Notice>
  );
}

/** A submission, a revision or a close that was not sent, or was cut on its way. */
function NotSubmitted(props: { failed: NonNullable<Submission["failed"]>; taken: Submission["taken"]; onDismiss: () => void }) {
  const { failed, taken, onDismiss } = props;
  const { t } = useTranslation(["exercise", "common"]);
  return (
    <Notice tone="danger">
      <p>{failed.cut ? t(`submission.cut.${taken}`) : failed.error.message}</p>
      <Button
        className="button button-small button-ghost button-icon"
        aria-label={t("close", { ns: "common" })}
        title={t("close", { ns: "common" })}
        onClick={onDismiss}
      >
        <Icon svg={dismissIcon} />
      </Button>
    </Notice>
  );
}

/** The student's name for a file of the exercise: the tab it is, when it is one. */
function useFileName() {
  const { t } = useTranslation("catalog");
  return (path: string) => {
    if (path === STATEMENT_TABLES_FILE) return t("uiLabels.startHere");
    const tab = (Object.keys(TABS) as Tab[]).find((tab) => TABS[tab].file === path) as Exclude<Tab, "editor"> | undefined;
    return tab ? t(`uiLabels.${tabLabelKey(tab)}`) : path;
  };
}

/** The work that is not on the server, but for what is on its way. */
function Unsaved({ files, onResolved }: { files: UnsavedFile[]; onResolved: () => void }) {
  const { t } = useTranslation(["exercise", "common"]);
  const { flush } = useExercise();
  const queries = useQueryClient();
  const nameOf = useFileName();
  const [asked, setAsked] = useState<string | null>(null);
  const conflict = files.find(({ state, path }) => state === "conflict" && path === asked);
  return (
    <>
      {files.map((file) => {
        const name = nameOf(file.path);
        if (file.state === "waiting") return null;
        if (file.state === "conflict")
          return (
            <Notice key={file.path} tone="warning">
              <p>{t("saves.conflict", { file: name })}</p>
              <Button className="button button-small" onClick={() => setAsked(file.path)}>
                {t("saves.choose")}
              </Button>
            </Notice>
          );
        const refused = file.state === "refused";
        return (
          <Notice key={file.path} tone={refused ? "danger" : "warning"}>
            <p>
              {refused
                ? t("autosave.failed", { path: name, message: unsavedError(file)?.message })
                : t("saves.kept", { file: name })}
            </p>
            {/* How it went is what this line says next. */}
            <ActionButton className="button button-small" action={() => flush().catch(() => {})}>
              {t("retry", { ns: "common" })}
            </ActionButton>
          </Notice>
        );
      })}
      {conflict && (
        <ConflictDialog
          file={conflict}
          name={nameOf(conflict.path)}
          onKeep={async (keep) => {
            const { exerciseId, path } = conflict;
            queries.setQueryData(fileQuery(exerciseId, path).queryKey, await resolveFile({ exerciseId, path }, keep));
            // Until its dialog is gone nothing else takes the focus.
            flushSync(() => setAsked(null));
            onResolved();
          }}
          onClose={() => setAsked(null)}
        />
      )}
    </>
  );
}
