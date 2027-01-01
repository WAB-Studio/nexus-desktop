import arrowIcon from "@fluentui/svg-icons/icons/arrow_right_16_regular.svg?raw";
import checkIcon from "@fluentui/svg-icons/icons/checkmark_12_filled.svg?raw";
import newerIcon from "@fluentui/svg-icons/icons/chevron_left_16_regular.svg?raw";
import olderIcon from "@fluentui/svg-icons/icons/chevron_right_16_regular.svg?raw";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { ExerciseList as List, ListedExercise } from "studyaid-client/api";
import { LANGUAGE_NAMES } from "studyaid-client/exercise";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { remember, restored } from "../../window/reloadState";
import { Capybara } from "../capybara/Capybara";
import { CourseLogo } from "../curriculum/CourseLogo";
import { KindIcon } from "../curriculum/KindIcon";
import { DepthBars } from "../curriculum/Progress";
import { useExerciseNames, useTrackColor } from "../curriculum/useCurriculum";
import { GenerationCard } from "../generation/GenerationCard";
import { underWay, useGeneration } from "../generation/useGeneration";
import { DEPTH_NAMES } from "../lib/syllabus";
import "./exercises.css";
import { useExercises } from "./useExercises";

/** The exercises on one line: the open ones, the ones being written and the closed ones, a page at a time. One on hold
 * (its track out of focus, its program archived) is not here: it comes back with its track. */
export function ExerciseList() {
  const { t } = useTranslation(["home", "translation"]);
  const { data, error, refetch } = useExercises();
  const written = underWay(useGeneration().data).length;
  // Nothing to do yet: the capybara dives until there is, and comes up before it goes.
  const waits = written > 0 && data?.open.every(({ onHold }) => onHold);
  const [diving, setDiving] = useState(false);
  if (waits && !diving) setDiving(true);
  if (!data) return error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton />;
  if (data.open.length + data.closedTotal === 0 && !diving)
    return (
      <GenerationCard>
        <p className="view-message">{t("exerciseList.empty")}</p>
      </GenerationCard>
    );
  const open = (status: ListedExercise["status"]) => data.open.filter((exercise) => exercise.status === status && !exercise.onHold);
  const current = open("in_progress");
  const pending = open("pending");
  return (
    <ol className="exercise-line rise-list">
      {current.length > 0 && <Heading name="inProgress" count={current.length} />}
      {current.map((exercise) => (
        <OpenExercise key={exercise.id} exercise={exercise} current />
      ))}
      {pending.length + written > 0 && <Heading name="pending" count={pending.length + written} />}
      {pending.map((exercise) => (
        <OpenExercise key={exercise.id} exercise={exercise} />
      ))}
      <li className="exercise-written">
        <GenerationCard />
      </li>
      {diving && (
        <li className="exercise-waiting">
          <Capybara
            scene="dive"
            phase={waits ? "under" : undefined}
            onEnd={() => setDiving(false)}
            label={t("studyaid.view.capybara.dive", { ns: "translation" })}
          />
        </li>
      )}
      {data.closedTotal > 0 && <ClosedExercises list={data} />}
    </ol>
  );
}

function Heading({ name, count, children }: { name: "inProgress" | "pending" | "closed"; count: number; children?: ReactNode }) {
  const { t } = useTranslation("home");
  return (
    <li className="exercise-heading">
      <h2>
        {t(`exerciseList.groups.${name}`)} · {count}
      </h2>
      {children}
    </li>
  );
}

/** Kept while the window lives, so coming back from an exercise opens it again. */
const PAGE = "studyaid.exercises.page";

/** `list`: its first page. A page that can't be read says so in its place, with the rest of the line as it is. */
function ClosedExercises({ list }: { list: List }) {
  const { t } = useTranslation("home");
  const [asked, setAsked] = useState(() => Number(restored(PAGE)) || 0);
  const pages = Math.ceil(list.closedTotal / list.pageSize);
  const page = Math.min(asked, pages - 1);
  const { data, error, refetch, isPlaceholderData } = useExercises(page);
  const nav = useRef<HTMLElement>(null);
  const turn = (to: number) => {
    flushSync(() => setAsked(to));
    remember(PAGE, String(to));
    // The button of the last page there is goes off.
    if (document.activeElement === document.body || (document.activeElement as HTMLButtonElement).disabled)
      nav.current?.querySelector<HTMLElement>("button:enabled")?.focus();
  };
  return (
    <>
      <Heading name="closed" count={list.closedTotal}>
        {pages > 1 && (
          <nav ref={nav} aria-label={t("exerciseList.pages")} className="exercise-pages">
            <Button className="button button-small button-ghost" disabled={page === 0} onClick={() => turn(page - 1)}>
              <Icon svg={newerIcon} small />
              {t("exerciseList.newer")}
            </Button>
            <span aria-live="polite">{t("exerciseList.pageOf", { page: page + 1, count: pages })}</span>
            <Button className="button button-small button-ghost" disabled={page === pages - 1} onClick={() => turn(page + 1)}>
              {t("exerciseList.older")}
              <Icon svg={olderIcon} small />
            </Button>
          </nav>
        )}
      </Heading>
      {error && !data && (
        <li className="exercise-error">
          <LoadError message={error.message} onRetry={refetch} />
        </li>
      )}
      {data?.closed.map((exercise) => (
        <ClosedExercise key={exercise.id} exercise={exercise} stale={isPlaceholderData} />
      ))}
    </>
  );
}

const colored = (color: string) => ({ "--track": color }) as CSSProperties;

/** An open exercise: a bubble in its track's color, all of it the way in. */
function OpenExercise({ exercise, current }: { exercise: ListedExercise; current?: boolean }) {
  const { t } = useTranslation("home");
  const { id, track, depth, title, hook, language } = exercise;
  const names = useExerciseNames(exercise);
  const color = useTrackColor(track);
  return (
    <li className="exercise-open" style={colored(color)}>
      <CourseLogo track={track} level={names.level} size="lg" />
      <Link to={`/exercises/${id}`} className="exercise-bubble" data-current={current}>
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
    </li>
  );
}

function ClosedExercise({ exercise, stale }: { exercise: ListedExercise; stale: boolean }) {
  const { t } = useTranslation();
  const names = useExerciseNames(exercise);
  return (
    <li className="exercise-closed" style={colored(useTrackColor(exercise.track))} data-stale={stale || undefined}>
      <span className="exercise-check">
        <Icon svg={checkIcon} small />
      </span>
      <Link to={`/exercises/${exercise.id}`}>
        <span className="exercise-closed-title">{exercise.title}</span>
        {exercise.void && <span className="chip chip-neutral">{t("studyaid.view.exerciseVoid")}</span>}
        <span className="exercise-track">{names.track}</span>
        <KindName exercise={exercise} />
      </Link>
    </li>
  );
}

function KindName({ exercise: { kind, kindIcon, kindLabel, diagnostic } }: { exercise: ListedExercise }) {
  const { t } = useTranslation("catalog");
  return (
    <span className="exercise-kind">
      <KindIcon icon={kindIcon} small />
      {diagnostic ? t("diagnosticKind") : t(`kinds.${kind}`, { defaultValue: kindLabel })}
    </span>
  );
}
