import { useTranslation } from "react-i18next";
import type { Adaptation, AdaptedCourse, AdaptedTopic } from "studyaid-client/community";
import { OriginLine } from "./OriginLine";
import "./paths.css";

type Change = AdaptedTopic["change"] | AdaptedCourse["change"];

/** Each thing done with a topic or a course, in the order they are counted. */
const CHIPS: Record<Change, string> = {
  kept: "chip-neutral",
  deeper: "chip-wait",
  lighter: "chip-wait",
  changed: "chip-wait",
  added: "chip-count",
  dropped: "chip-fail",
  outlined: "chip-outline",
};
const CHANGES = Object.keys(CHIPS) as Change[];

/** What the designer did with a published path, and why: the topics of what is built now, then its other courses. */
export function AdaptedPath({ path, topics, courses }: Adaptation) {
  const { t } = useTranslation("paths");
  const counts = CHANGES.map((change) => ({ change, count: topics.filter((topic) => topic.change === change).length }));
  return (
    <section aria-label={t("adapted.topics")} className="proposal-box adapted">
      <OriginLine {...path} />
      <p className="proposal-row">
        {counts.map(
          ({ change, count }) =>
            count > 0 && (
              <span key={change} className={`chip ${CHIPS[change]}`}>
                {t(`adapted.change.${change}`)} {count}
              </span>
            ),
        )}
      </p>
      {/* The new topics come last: here, in their course. */}
      {[...new Set(topics.map((topic) => topic.course))].map((course) => (
        <div key={course}>
          <p className="proposal-name">{course}</p>
          <ol className="adapted-line">
            {topics
              .filter((topic) => topic.course === course)
              .map((topic) => (
                <Stop key={topic.id} {...topic} />
              ))}
          </ol>
        </div>
      ))}
      {courses.length > 0 && (
        <div>
          <p className="proposal-name">{t("adapted.courses")}</p>
          <ol className="adapted-line">
            {courses.map((course) => (
              <Stop key={course.level} {...course} />
            ))}
          </ol>
          {courses.some(({ change }) => change === "outlined") && <p className="proposal-note">{t("adapted.outlines")}</p>}
        </div>
      )}
    </section>
  );
}

function Stop({ name, change, reason }: { name: string; change: Change; reason?: string }) {
  const { t } = useTranslation("paths");
  return (
    <li data-change={change}>
      {change === "dropped" ? <del>{name}</del> : <span>{name}</span>}
      <span className={`chip ${CHIPS[change]}`}>{t(`adapted.change.${change}`)}</span>
      {reason && <p className="proposal-note">{reason}</p>}
    </li>
  );
}
