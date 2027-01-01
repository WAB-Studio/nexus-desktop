import arrowIcon from "@fluentui/svg-icons/icons/arrow_right_16_regular.svg?raw";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { ListedExercise } from "studyaid-client/api";
import { LANGUAGE_NAMES } from "studyaid-client/exercise";
import { Icon } from "../../common/Icon";
import { useCardsFirst } from "../cards/useCardsFirst";
import { CourseLogo } from "../curriculum/CourseLogo";
import { KindIcon } from "../curriculum/KindIcon";
import { DepthBars } from "../curriculum/Progress";
import { useExerciseNames, useTrackColor } from "../curriculum/useCurriculum";
import { DEPTH_NAMES } from "../lib/syllabus";
import "./exercises.css";

/** An open exercise, in its track's color, all of it the way in. `logo`: where its course's is not beside it. */
export function ExerciseBubble({ exercise, current, logo }: { exercise: ListedExercise; current?: boolean; logo?: boolean }) {
  const { t } = useTranslation("home");
  const { id, track, depth, title, hook, language } = exercise;
  const names = useExerciseNames(exercise);
  const color = useTrackColor(track);
  const cards = useCardsFirst(exercise);
  return (
    <>
      {cards.dialog}
      <Link
        to={`/exercises/${id}`}
        className="exercise-bubble"
        data-current={current || undefined}
        style={{ "--track": color } as CSSProperties}
        onClick={cards.offer}
      >
        <span className="exercise-track">
          {logo && <CourseLogo track={track} level={names.level} />}
          <span className="exercise-names" title={names.topic ? `${names.track} · ${names.topic}` : undefined}>
            {names.track}
            {names.topic && <span className="exercise-topic"> · {names.topic}</span>}
          </span>
          <span className="exercise-depth">
            <DepthBars reached={depth} color={color} />
            {DEPTH_NAMES[depth]}
          </span>
        </span>
        <span className="exercise-title">{title}</span>
        {hook && <span className="exercise-hook">{hook}</span>}
        <span className="exercise-foot">
          <KindName exercise={exercise} />
          {language && <span className="mono">{LANGUAGE_NAMES[language]}</span>}
          <span className="button button-small exercise-go">
            {t(current ? "exerciseList.continue" : "exerciseList.start")}
            <Icon svg={arrowIcon} small />
          </span>
        </span>
      </Link>
    </>
  );
}

export function KindName({ exercise: { kind, kindIcon, kindLabel, diagnostic } }: { exercise: ListedExercise }) {
  const { t } = useTranslation("catalog");
  return (
    <span className="exercise-kind">
      <KindIcon icon={kindIcon} small />
      {diagnostic ? t("diagnosticKind") : t(`kinds.${kind}`, { defaultValue: kindLabel })}
    </span>
  );
}
