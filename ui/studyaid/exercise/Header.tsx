import backIcon from "@fluentui/svg-icons/icons/arrow_left_16_regular.svg?raw";
import pausedIcon from "@fluentui/svg-icons/icons/pause_16_regular.svg?raw";
import timerIcon from "@fluentui/svg-icons/icons/timer_16_regular.svg?raw";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { LANGUAGE_NAMES } from "studyaid-client/exercise";
import { Icon } from "../../common/Icon";
import { MathText } from "../common/MathText";
import { CourseLogo } from "../curriculum/CourseLogo";
import { useExerciseNames } from "../curriculum/useCurriculum";
import { mathName } from "../lib/mathName";
import { formatMinutes } from "../lib/time";
import { useExercise } from "./contracts";

/** What the exercise is, how it goes and what can be done with it. */
export function Header({ status, children }: { status: ReactNode; children: ReactNode }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { detail, closed } = useExercise();
  const { exercise } = detail;
  const names = useExerciseNames(exercise);
  const kind = exercise.diagnostic
    ? t("diagnosticKind", { ns: "catalog" })
    : t(`kinds.${exercise.kind}`, { ns: "catalog", defaultValue: exercise.kindLabel });
  const about = [names.track, names.topic, kind, exercise.language && LANGUAGE_NAMES[exercise.language]].filter(Boolean).join(" · ");
  return (
    <header className="exercise-header">
      <Link to="/" className="exercise-back" aria-label={t("page.back")} title={t("page.back")}>
        <Icon svg={backIcon} small />
        <span>{t("studyaid.name", { ns: "translation" })}</span>
      </Link>
      <div className="exercise-name" title={[about, exercise.hook && (mathName(exercise.hook) ?? exercise.hook)].filter(Boolean).join("\n")}>
        <CourseLogo track={exercise.track} level={names.level} />
        <h1>
          <MathText text={exercise.title} />
        </h1>
        {closed && <span className={`chip ${exercise.void ? "chip-neutral" : "chip-ok"}`}>{exercise.void ? t("studyaid.view.exerciseVoid", { ns: "translation" }) : t("header.closed")}</span>}
      </div>
      {!exercise.diagnostic && (
        <span className="exercise-level">
          {t(`depths.${exercise.depth}`, { ns: "catalog" })} · {t(`scaffolding.${exercise.scaffolding}`, { ns: "catalog" })}
        </span>
      )}
      <div className="exercise-status">{status}</div>
      <div className="exercise-actions">{children}</div>
    </header>
  );
}

/** With another icon, and fainter, while it does not count. */
export function ActiveTimer({ minutes, active }: { minutes: number; active: boolean }) {
  const { t } = useTranslation("exercise");
  const time = formatMinutes(minutes);
  return (
    <span
      role="img"
      className="exercise-timer"
      data-paused={!active || undefined}
      title={t(active ? "timer.active" : "timer.paused")}
      aria-label={t(active ? "timer.label" : "timer.labelPaused", { time })}
    >
      <Icon svg={active ? timerIcon : pausedIcon} small />
      {time}
    </span>
  );
}
