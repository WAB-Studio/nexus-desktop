import type { Course } from "studyaid-client/api";
import { topicCounts } from "../lib/roadmap";
import { PlacedCount } from "./Progress";
import { TopicRow } from "./TopicRow";
import type { Progress } from "./topicText";

/** A built course's units and their topics, numbered through the course; a retired one keeps its place with no number. */
export function CourseUnits({ course, progress }: { course: Course; progress: Progress | undefined }) {
  const names = new Map(course.units.flatMap(({ topics }) => topics).map(({ id, name }) => [id, name]));
  let number = 0;
  return course.units.map((unit) => {
    const counts = topicCounts(unit.topics.filter((topic) => !topic.retired), progress);
    return (
      <section key={unit.id} aria-label={unit.name} className="syllabus-unit">
        <header title={unit.goal}>
          <h3>{unit.name}</h3>
          <span className="syllabus-note unit-list-count">
            <PlacedCount count={counts.placed} />
            <span>
              {counts.practiced}/{counts.total}
            </span>
          </span>
        </header>
        <ol className="syllabus-list">
          {unit.topics.map((topic) => (
            <TopicRow key={topic.id} number={topic.retired ? null : ++number} topic={topic} progress={progress} names={names} />
          ))}
        </ol>
      </section>
    );
  });
}
