import moreIcon from "@fluentui/svg-icons/icons/add_16_regular.svg?raw";
import wonIcon from "@fluentui/svg-icons/icons/trophy_20_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WeeklyProgress } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { keep, kept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { Asks } from "../common/Asks";
import { useCurriculum, useCurriculumProgress, useTrackColors } from "../curriculum/useCurriculum";
import { api, keys } from "../data/client";
import { GenerateError } from "../generation/GenerateError";
import { useGenerate, useGeneration } from "../generation/useGeneration";
import { few } from "../lib/few";
import { jobTrack } from "../lib/generation";
import { localDate } from "../lib/time";
import { useExercises } from "./useExercises";
import { WeekCard, WeekTracks } from "./WeekCard";

/** Each track's count when the week was last seen, so what was done since is drawn as won. */
const SEEN = "studyaid.week.seen";
interface Seen {
  week: string;
  done: Record<string, number>;
}

/** The exercises closed this week against each track's target. A track that met its own gets no more by itself:
 * «Practice more» asks for one. `children`: the capybara, behind its title and its ring. */
export function Week({ children }: { children?: ReactNode }) {
  const { t } = useTranslation("home");
  const { data, error, refetch } = useQuery({ queryKey: keys.weekly, queryFn: api.weekly });
  return (
    <WeekCard week={data}>
      {data?.met && (
        <div className="week-met pop">
          <Icon svg={wonIcon} />
          <div>
            <p>{t("weekly.met")}</p>
            <Moved since={data.weekStart} />
          </div>
        </div>
      )}
      {!data && (error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="lines" />)}
      {data && (data.tracks.length > 0 ? <Tracks week={data} /> : <p className="view-message">{t("weekly.noTracks")}</p>)}
      {children}
    </WeekCard>
  );
}

/** The topics whose goal an exercise closed this week met. */
function Moved({ since }: { since: string }) {
  const { t } = useTranslation();
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const from = localDate(since);
  const names = curriculum?.courses
    .flatMap(({ units }) => units.flatMap(({ topics }) => topics))
    .filter(({ id }) => progress?.topics[id]?.worked.some(({ result, date }) => result === "met" && new Date(date) >= from))
    .map(({ name }) => name);
  return !!names?.length && <p>{t("studyaid.view.weekMoved", { names: few(names) })}</p>;
}

function Tracks({ week }: { week: WeeklyProgress }) {
  const { t } = useTranslation("home");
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
  const color = useTrackColors();
  // A track with an exercise open or on its way gets no other.
  const busy = new Set([
    ...(exercises?.open.map(({ track }) => track) ?? []),
    ...[...(queue?.running ?? []), ...(queue?.queued ?? [])].map(jobTrack),
  ]);
  return (
    <WeekTracks
      met={week.met}
      list={list}
      tracks={week.tracks.map(({ track, name, done, target }) => ({ name, done, target, color: color(track), before: before(track, done) }))}
      more={(index) => {
        const { track, name, done, target } = week.tracks[index];
        const asked = generate.variables === track;
        return (
          <Asks>
            {target > 0 && done >= target && !busy.has(track) && (
              <Button
                className="button button-icon week-more"
                aria-label={`${t("weekly.practiceMore")}: ${name}`}
                title={t("weekly.practiceMore")}
                pending={asked && generate.isPending}
                disabled={generate.isPending}
                onClick={() => generate.mutate(track, { onSuccess: () => list.current?.focus() })}
              >
                <Icon svg={moreIcon} small />
              </Button>
            )}
            {asked && <GenerateError error={generate.error} />}
          </Asks>
        );
      }}
    />
  );
}
