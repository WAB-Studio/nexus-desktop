import metIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import wonIcon from "@fluentui/svg-icons/icons/trophy_20_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WeeklyProgress } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { keep, kept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { useCurriculum, useCurriculumProgress } from "../curriculum/useCurriculum";
import { api, keys } from "../data/client";
import { GenerateError } from "../generation/GenerateError";
import { useGenerate, useGeneration } from "../generation/useGeneration";
import { jobTrack } from "../lib/generation";
import { localDate } from "../lib/time";
import { TRACK_LOCKED, trackColor } from "../lib/trackColor";
import { useExercises } from "./useExercises";
import { WeekRing } from "./WeekRing";
import "./week.css";

/** Each track's count when the week was last seen, so what was done since is drawn as won. */
const SEEN = "studyaid.week.seen";
interface Seen {
  week: string;
  done: Record<string, number>;
}

/** The exercises closed this week against each track's target. A track that met its own gets no more by itself:
 * «Practice more» asks for one. `children`, under them: the capybara. */
export function Week({ children }: { children?: ReactNode }) {
  const { t, i18n } = useTranslation("home");
  const id = useId();
  // Both are days, with no time: read in UTC they stay the ones they are.
  const days = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", timeZone: "UTC" });
  const { data, error, refetch } = useQuery({ queryKey: keys.weekly, queryFn: api.weekly });
  return (
    <section className="panel week" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("weekly.heading")}</h2>
        {data && <span className="home-note">{days.formatRange(new Date(data.weekStart), new Date(data.weekEnd))}</span>}
      </div>
      {!data && (error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="lines" />)}
      {data?.met && (
        <div className="week-met pop">
          <Icon svg={wonIcon} />
          <div>
            <p>{t("weekly.met")}</p>
            <Moved since={data.weekStart} />
          </div>
        </div>
      )}
      {data && (data.tracks.length > 0 ? <Tracks week={data} /> : <p className="view-message">{t("weekly.noTracks")}</p>)}
      {children}
    </section>
  );
}

/** The topics whose goal an exercise closed this week met. */
function Moved({ since }: { since: string }) {
  const { t, i18n } = useTranslation();
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const from = localDate(since);
  const names = curriculum?.courses
    .flatMap(({ units }) => units.flatMap(({ topics }) => topics))
    .filter(({ id }) => progress?.topics[id]?.worked.some(({ result, date }) => result === "met" && new Date(date) >= from))
    .map(({ name }) => name);
  return !!names?.length && <p>{t("studyaid.view.weekMoved", { names: new Intl.ListFormat(i18n.language).format(names) })}</p>;
}

function Tracks({ week }: { week: WeeklyProgress }) {
  const { t } = useTranslation("home");
  const { data: curriculum } = useCurriculum();
  const { data: exercises } = useExercises();
  const { data: queue } = useGeneration();
  const generate = useGenerate();
  const list = useRef<HTMLUListElement>(null);
  // As it was when the home opened: a count that grows meanwhile is won too.
  const [seen, setSeen] = useState(() => kept<Seen>(SEEN));
  useEffect(() => {
    keep(SEEN, { week: week.weekStart, done: Object.fromEntries(week.tracks.map(({ track, done }) => [track, done])) } satisfies Seen);
  }, [week]);
  // Hidden, its animations play again when it is back: what was won then is won no more.
  useEffect(() => () => setSeen(kept<Seen>(SEEN)), []);
  // Never seen: nothing is won. Another week: all of it is.
  const before = (track: string, done: number) => (!seen ? done : seen.week === week.weekStart ? (seen.done[track] ?? done) : 0);
  const color = (track: string) => (curriculum ? trackColor(curriculum, track) : TRACK_LOCKED);
  // A track with an exercise open or on its way gets no other.
  const busy = new Set([
    ...(exercises?.open.map(({ track }) => track) ?? []),
    ...[...(queue?.running ?? []), ...(queue?.queued ?? [])].map(jobTrack),
  ]);
  return (
    <div className="week-tracks">
      <WeekRing
        met={week.met}
        tracks={week.tracks.map(({ track, done, target }) => ({ done, target, color: color(track), before: before(track, done) }))}
      />
      <ul ref={list} tabIndex={-1} aria-label={t("weekly.heading")} className="rise-list">
        {week.tracks.map(({ track, name, done, target }) => {
          const met = target > 0 && done >= target;
          const asked = generate.variables === track;
          return (
            <li key={track}>
              <span className="week-dot" style={{ background: color(track) }} aria-hidden />
              <span className="week-name" title={name}>
                {name}
              </span>
              <span role="img" className="week-count mono" data-met={met || undefined} aria-label={t("weekly.barLabel", { name, done, target })}>
                {met && <Icon key={String(before(track, done) < target)} svg={metIcon} small className={before(track, done) < target ? "pop" : undefined} />}
                {done}/{target}
              </span>
              {met && !busy.has(track) && (
                <Button
                  className="button button-small button-ghost"
                  pending={asked && generate.isPending}
                  disabled={generate.isPending}
                  onClick={() => generate.mutate(track, { onSuccess: () => list.current?.focus() })}
                >
                  {t("weekly.practiceMore")}
                </Button>
              )}
              {asked && <GenerateError error={generate.error} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
