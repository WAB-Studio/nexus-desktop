// What the syllabus's screens and the home say of tracks, courses and topics. `t` is a component's, with the namespace
// each function names.

import type { TFunction } from "i18next";
import type { Course, CourseView, Curriculum, CurriculumProgress, Exercise, ListedExercise, Topic, TopicPhase, TopicProgress, Track } from "studyaid-client/api";
import { LANGUAGE_NAMES } from "studyaid-client/exercise";
import i18n from "../i18n";
import { courseShare, isSketch, topicCounts } from "./roadmap";

export const percent = (p: number) => `${Math.round(p * 100)}%`;

/** Why a track or an exercise waits out of focus, with the `home` namespace's `t`. */
export const waitingText = (t: TFunction, w: NonNullable<ListedExercise["onHold"]>) =>
  w.kind === "after" ? t(w.paused ? "waiting.afterPaused" : "waiting.after", { ref: w.ref }) : t(`waiting.${w.kind}`);

/** A course's topics but the retired ones. */
export const liveTopics = (c: Course) => c.units.flatMap((u) => u.topics).filter((t) => !t.retired);

/** Every topic of the syllabus, in course and syllabus order. */
export const allTopics = (c: Curriculum): Topic[] => c.courses.flatMap((x) => x.units.flatMap((u) => u.topics));

/** Each depth's name in the interface language, read at render time (getters). */
export const DEPTH_NAMES: Record<Exercise["depth"], string> = {
  get 1() {
    return i18n.t("depth.understand", { ns: "home" });
  },
  get 2() {
    return i18n.t("depth.implement", { ns: "home" });
  },
  get 3() {
    return i18n.t("depth.decide", { ns: "home" });
  },
};

export interface TrackInfo {
  track: Track;
  courses: Course[];
  /** Absent for a paused track. */
  view: CourseView | undefined;
  /** Number of the course in course, if any. */
  current: number | null;
  /** The course shown: the current one; with none (a paused track), its first unfinished course, else the last. */
  shown: Course | undefined;
  /** The course number a build would add, if it can be built now. */
  next: number | null;
}

export function trackInfo(track: Track, courses: Course[], view: CourseView | undefined, progress: CurriculumProgress | undefined): TrackInfo {
  const current = view?.level ?? null;
  const next = (courses.at(-1)?.level ?? 0) + 1;
  return {
    track,
    courses,
    view,
    current,
    shown: courses.find((c) => c.level === current) ?? courses.find((c) => isSketch(c) || courseShare(c, progress) < 1) ?? courses.at(-1),
    next: current === null || next === current + 1 ? next : null,
  };
}

/** The track's kinds and, with code exercises, its languages (the first is the default). */
export function trackScope(tr: TFunction, t: Track): string {
  const kinds = t.kinds.filter((k) => k.weight > 0).map((k) => `${k.kind} ${Math.round(k.weight * 100)}%`);
  const languages = t.languages.map((l) => LANGUAGE_NAMES[l] ?? l);
  return [tr("curriculum.kinds", { kinds: kinds.join(", ") }), languages.length ? languages.join(", ") : null].filter(Boolean).join(" · ");
}

/**
 * The course's line under the track's name: its name, the percentage mastered (mastery only, never inflated), the
 * topics done, and apart those in practice and those only placed, each with the plural of its own count.
 */
export function courseHeadline(tr: TFunction, course: Course, progress: CurriculumProgress | undefined): string {
  const name = course.name || tr("curriculum.course", { level: course.level });
  if (isSketch(course)) return `${name} · ${tr("curriculum.sketch")}`;
  const c = topicCounts(liveTopics(course), progress?.topics);
  return [
    name,
    tr("curriculum.mastered", { percent: percent(courseShare(course, progress)) }),
    tr("curriculum.topicsDone", { done: c.practiced, count: c.total }),
    c.inPractice > 0 && tr("curriculum.inPractice", { count: c.inPractice }),
    c.placed > 0 && tr("placed.count", { ns: "home", count: c.placed }),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * What is left to reach the next state, in one plain sentence from the mastery rule (the server's): BREADTH
 * exercises with good parts at the topic's own depth (`left` more), then enough good parts at it; a placed topic waits
 * for one exercise; a topic in review closes it with good answers on two different days. Nothing once mastered.
 */
export function nextStep(tr: TFunction, t: Topic, stats: TopicProgress | undefined): [string, string] | null {
  const phase = stats?.phase ?? "not_started";
  if (phase === "placed") return [tr("curriculum.topic.toConfirm"), tr("curriculum.topic.needPlaced")];
  if (phase === "review") return [tr("curriculum.topic.toCloseReview"), tr("curriculum.topic.needReview")];
  if (phase === "mastered") return null;
  const left = stats?.left ?? null;
  if (left === null) return null;
  return [tr("curriculum.topic.toMaster"), left > 0 ? tr("curriculum.topic.needMore", { count: left, depth: t.depth }) : tr("curriculum.topic.needAlmost", { depth: t.depth })];
}

/** Human names of an exercise's track and main topic, and the level of the topic's course, from the syllabus (falls back to the ids). */
export function exerciseNames(e: Exercise, data: Curriculum | undefined): { track: string; topic: string | null; level: number | null } {
  const main = e.topics.find((t) => t.role === "main")?.id ?? null;
  const course = main ? data?.courses.find((c) => c.units.some((u) => u.topics.some((t) => t.id === main))) : undefined;
  return {
    track: data?.tracks.find((t) => t.id === e.track)?.name ?? e.track,
    topic: main && ((data && allTopics(data).find((t) => t.id === main)?.name) ?? main),
    level: course?.level ?? null,
  };
}

/** The order the course's summary bar draws the phases in. */
export const PHASES: readonly TopicPhase[] = ["mastered", "review", "passed", "in_practice", "placed", "not_started"];
