import arrowIcon from "@fluentui/svg-icons/icons/arrow_right_16_regular.svg?raw";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { ListedExercise } from "studyaid-client/api";
import { LANGUAGE_NAMES } from "studyaid-client/exercise";
import { Icon } from "../../common/Icon";
import { useMedia } from "../../common/useMedia";
import { useCardsFirst } from "../cards/useCardsFirst";
import { useConnected } from "../data/connection";
import { MathText } from "../common/MathText";
import { KindIcon } from "../curriculum/KindIcon";
import { DepthBars } from "../curriculum/Progress";
import { useExerciseNames, useTrackColor } from "../curriculum/useCurriculum";
import { DEPTH_NAMES } from "../lib/syllabus";
import "./exercises.css";

/** Whether an exercise opens on this screen: what needs a desk (`desk`, which the server says) does not where a finger is the
 * pointer. */
export function useOpensHere() {
  const touch = useMedia("(pointer: coarse)");
  return ({ desk }: Pick<ListedExercise, "desk">) => !touch || !desk;
}

/** An open exercise, in its track's color, all of it the way in. One that does not open on this screen only says so; and with
 * no computer to work nothing starts: one that was begun opens to be read. */
export function ExerciseBubble({ exercise, current }: { exercise: ListedExercise; current?: boolean }) {
  const { t } = useTranslation("home");
  const { id, track, depth, title, hook, language } = exercise;
  const names = useExerciseNames(exercise);
  const color = useTrackColor(track);
  const cards = useCardsFirst(exercise);
  const here = useOpensHere()(exercise);
  const connected = useConnected();
  const opens = here && (connected || exercise.status === "in_progress");
  const look = { className: "exercise-bubble", "data-current": current || undefined, style: { "--track": color } as CSSProperties };
  const content = (
    <>
      <span className="exercise-track">
        <span className="exercise-names" title={names.topic ? `${names.track} · ${names.topic}` : undefined}>
          {names.track}
          {names.topic && <span className="exercise-topic"> · {names.topic}</span>}
        </span>
        <span className="exercise-depth">
          <DepthBars reached={depth} color={color} />
          {DEPTH_NAMES[depth]}
        </span>
      </span>
      <span className="exercise-title">
        <MathText text={title} />
      </span>
      {hook && (
        <span className="exercise-hook">
          <MathText text={hook} />
        </span>
      )}
      <span className="exercise-foot">
        <KindName exercise={exercise} />
        {language && <span className="mono">{LANGUAGE_NAMES[language]}</span>}
        {!here && <span className="exercise-desk">{t("exerciseList.desk")}</span>}
        {here && connected && (
          <span className="button button-small exercise-go">
            {t(current ? "exerciseList.continue" : "exerciseList.start")}
            <Icon svg={arrowIcon} small />
          </span>
        )}
      </span>
    </>
  );
  if (!opens)
    return (
      <div {...look} data-desk>
        {content}
      </div>
    );
  return (
    <>
      {cards.dialog}
      <Link {...look} to={`/exercises/${id}`} onClick={cards.offer}>
        {content}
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
