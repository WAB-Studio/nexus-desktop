// What the student earned by studying, as the syllabus and its progress tell it: never what a diagnostic only placed.
import type { Curriculum, CurriculumProgress, Topic, TopicExercise } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { isSketch, unitStates } from "./roadmap";

export interface Earned {
  id: string;
  /** The last exercise closed on it. */
  by?: TopicExercise;
}

/** The last exercise closed on any of them. */
const lastOn = (topics: Topic[], progress: CurriculumProgress) =>
  topics
    .flatMap(({ id }) => progress.topics[id]?.worked.find(({ result }) => result !== "open") ?? [])
    .reduce<TopicExercise | undefined>((last, each) => (last && last.date >= each.date ? last : each), undefined);

const topicsOf = (data: Curriculum) => data.courses.flatMap(({ units }) => units.flatMap(({ topics }) => topics));

export const lastStudied = (data: Curriculum, progress: CurriculumProgress) => lastOn(topicsOf(data), progress)?.date;

/** The units with every topic done by practice. */
export function unitsDone(data: Curriculum, progress: CurriculumProgress): Earned[] {
  const states = unitStates(data, progress);
  return data.courses.flatMap(({ units }) => units).flatMap(({ id, topics }) => (states.get(id) === "done" ? [{ id, by: lastOn(topics, progress) }] : []));
}

/** The courses with every unit done so. */
export function coursesDone(data: Curriculum, progress: CurriculumProgress): (Earned & { units: number })[] {
  const done = new Set(unitsDone(data, progress).map(({ id }) => id));
  return data.courses
    .filter((course) => !isSketch(course) && course.units.every(({ id }) => done.has(id)))
    .map((course) => ({ id: courseKey(course), units: course.units.length, by: lastOn(course.units.flatMap(({ topics }) => topics), progress) }));
}

/** The topics mastered by studying, the first worked on first; as the server counts them for others. */
export const topicsMastered = (data: Curriculum, progress: CurriculumProgress): (Earned & { name: string; track: string })[] =>
  data.courses
    .filter(({ archived }) => !archived)
    .flatMap(({ track, units }) => units.flatMap(({ topics }) => topics.filter(({ retired }) => !retired).map((topic) => ({ track, topic }))))
    .filter(({ topic }) => ["mastered", "review"].includes(progress.topics[topic.id]?.phase ?? ""))
    .map(({ track, topic }) => ({ id: topic.id, name: topic.name, track, by: lastOn([topic], progress), since: progress.topics[topic.id].worked.at(-1)?.date ?? "" }))
    .sort((a, b) => a.since.localeCompare(b.since));
