import { useTranslation } from "react-i18next";
import type { Course, TopicPhase } from "studyaid-client/api";
import { liveTopics, PHASES } from "../lib/syllabus";
import { exerciseDate, type Progress } from "./topicText";

/** How many of the course's topics are in each phase, and the last exercise on any of them: what exists below mastery
 * shows, while the percentage stays mastery only. */
export function CourseSummary({ course, progress }: { course: Course; progress: Progress | undefined }) {
  const { t } = useTranslation("settings");
  const topics = liveTopics(course);
  if (!topics.length) return null;
  const count = (phase: TopicPhase) => topics.filter(({ id }) => (progress?.[id]?.phase ?? "not_started") === phase).length;
  const phases = PHASES.map((phase) => ({ phase, count: count(phase) })).filter((each) => each.count > 0 || each.phase !== "review");
  const last = topics
    .flatMap(({ id }) => progress?.[id]?.worked ?? [])
    .sort((a, b) => b.date.localeCompare(a.date))
    .at(0);
  return (
    <section aria-label={t("curriculum.summary.label")} className="course-summary">
      <div className="course-summary-bar" aria-hidden>
        {phases.map((each) => each.count > 0 && <span key={each.phase} className="phase fill" data-phase={each.phase} style={{ flexGrow: each.count }} />)}
      </div>
      <ul>
        {phases.map((each) => (
          <li key={each.phase}>
            <span className="phase" data-phase={each.phase} />
            {t(`curriculum.topic.phase.${each.phase}`)}
            <b>{each.count}</b>
          </li>
        ))}
      </ul>
      <p className="syllabus-note">
        {last ? t("curriculum.summary.last", { title: last.title, date: exerciseDate(last) }) : t("curriculum.summary.none")}
      </p>
    </section>
  );
}
