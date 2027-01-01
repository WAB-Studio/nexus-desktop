// The home has one capybara, in one place at a time: where, and what it has to tell there.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { Curriculum } from "studyaid-client/api";
import { keep, kept } from "../../common/kept";
import { useEarned, useEarnedElsewhere } from "../capybara/useEarned";
import { useUnseen } from "../capybara/useUnseen";
import { useCurriculum, useCurriculumProgress } from "../curriculum/useCurriculum";
import { api, keys } from "../data/client";
import { useUnsavedFiles } from "../exercise/files";
import { underWay, useGeneration } from "../generation/useGeneration";
import { coursesDone, lastStudied, topicsMastered, unitsDone } from "../lib/earned";
import { localDate } from "../lib/time";
import { isLost } from "./LostWork";
import { useExercises } from "./useExercises";
import { useUsageLimit } from "./useUsageLimit";
import { useWhatsNew } from "./useWhatsNew";

/** From the first to the last: what happens once goes before what lasts, and the week's oranges are where it usually is. */
const ORDER = [
  /** A course was finished: a pup for each of its units swims by, over the courses. */
  "family",
  /** They are back after days away. */
  "leaves",
  /** What is new in this version, over its list, the first time. */
  "box",
  /** The Claude plan is at its limit, over until when. */
  "sun",
  /** There is work the server does not have. */
  "raft",
  /** No exercise to do and one on its way, in its place on the line. */
  "dive",
  /** New Year and the last day of October. */
  "dressed",
  /** A track's date is near, once for each date. */
  "headband",
  "week",
] as const;
type Place = (typeof ORDER)[number];

/** These wait for something, and have an ending for when it comes. */
const ENDS: Place[] = ["sun", "dive"];

const DAY_MS = 24 * 60 * 60_000;
const AWAY_DAYS = 4;
const NEAR_DAYS = 7;
/** What had its place once: a version, a track's date. */
const TOLD = "studyaid.home.told";
const LAST_HERE = "studyaid.home.last";

const isLongAgo = (at: number) => Date.now() - at > AWAY_DAYS * DAY_MS;

/** When the home was on this screen before now: they may have been at an exercise that is not closed. */
function useLastHere() {
  const [last, setLast] = useState<number | null>(null);
  useEffect(() => {
    setLast(kept<number>(LAST_HERE));
    keep(LAST_HERE, Date.now());
  }, []);
  return last;
}

/** `has`: where it has something to tell. */
export function usePlace(has: Record<Place, boolean>) {
  const first = ORDER.find((place) => has[place]);
  const [place, setPlace] = useState(first);
  const ending = place !== undefined && ENDS.includes(place) && !has[place];
  if (place !== first && !ending) setPlace(first);
  return { place, ending, onEnd: () => setPlace(first) };
}

/** What it wears today, if the day has something. */
function costume() {
  const today = new Date();
  const day = `${today.getMonth() + 1}-${today.getDate()}`;
  return day === "1-1" ? "party" : day === "10-31" ? "pumpkin" : undefined;
}

function nearDates({ tracks }: Curriculum) {
  const today = new Date().setHours(0, 0, 0, 0);
  const near = (date: string) => (localDate(date).getTime() - today) / DAY_MS;
  return tracks.flatMap(({ id, active, deadline }) => (active && deadline && near(deadline) >= 0 && near(deadline) <= NEAR_DAYS ? [`${id} ${deadline}`] : []));
}

export function useCapybara() {
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const { data: exercises } = useExercises();
  const { data: week } = useQuery({ queryKey: keys.weekly, queryFn: api.weekly });
  const written = underWay(useGeneration().data).length;
  const files = useUnsavedFiles();
  const until = useUsageLimit();
  const news = useWhatsNew();

  const earned = useMemo(
    () => curriculum && progress && { courses: coursesDone(curriculum, progress), units: unitsDone(curriculum, progress), topics: topicsMastered(curriculum, progress) },
    [curriculum, progress],
  );
  const done = earned?.courses;
  const finished = useEarned("courses", done)[0];
  useEarnedElsewhere(useMemo(() => earned && { ...earned, grown: earned.courses }, [earned]));
  const last = curriculum && progress && lastStudied(curriculum, progress);
  const here = useLastHere();
  const away = !!last && !!here && isLongAgo(Date.parse(last)) && isLongAgo(here);
  const back = useUnseen("away", useMemo(() => progress && (away ? [last] : []), [progress, away, last]));
  const near = curriculum ? nearDates(curriculum) : [];
  const [told] = useState(() => kept<string[]>(TOLD) ?? []);
  const unsent = files.filter((file) => file.state !== "waiting" && !isLost(file)).length;
  const wears = costume();

  const { place, ending, onEnd } = usePlace({
    family: !!finished,
    leaves: back.length > 0,
    box: !!news.lines && !told.includes(news.version!),
    sun: !!until,
    raft: unsent > 0,
    dive: written > 0 && !!exercises?.open.every(({ onHold }) => onHold),
    dressed: !!wears,
    headband: near.some((date) => !told.includes(date)),
    week: !!week?.tracks.length,
  });
  // Only once it is their turn.
  const tells = (place === "box" ? [news.version!] : place === "headband" ? near : []).join("\n");
  useEffect(() => {
    if (tells) keep(TOLD, [...new Set([...(kept<string[]>(TOLD) ?? []), ...tells.split("\n")])]);
  }, [tells]);
  return { place, ending, onEnd, until, news, unsent, wears, units: done?.find(({ id }) => id === finished)?.units };
}
export type HomeCapybara = ReturnType<typeof useCapybara>;
