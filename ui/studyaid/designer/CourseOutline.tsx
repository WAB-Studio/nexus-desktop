import { useTranslation } from "react-i18next";
import { sizeOf, type CurriculumProposal, type FieldChange } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { CourseLogo } from "../curriculum/CourseLogo";
import { Relations } from "../curriculum/Relations";
import { courseName } from "../lib/roadmap";
import { Change, Fields, type Mark } from "./Change";

/** A course as the proposal leaves it: its units and topics with their size, what is new or changed marked, and what goes
 * away. */
export function CourseOutline({ proposal, course: key }: { proposal: CurriculumProposal; course: string }) {
  const { t } = useTranslation("settings");
  const course = proposal.curriculum.courses.find((each) => courseKey(each) === key);
  if (!course)
    return (
      <p className="proposal-box proposal-row">
        <del>{key}</del> <Change change="removed" />
      </p>
    );

  const changes = new Map<string, { mark: Mark; fields: FieldChange[] }>();
  const removed: { id: string; name: string }[] = [];
  let own: FieldChange[] = [];
  for (const change of proposal.diff.changes) {
    if (change.kind === "track" || !("course" in change) || change.course !== key) continue;
    if (change.kind === "course" && change.change === "changed") own = change.fields;
    if (change.kind !== "unit" && change.kind !== "topic") continue;
    if (change.change === "removed") removed.push(change);
    else changes.set(change.id, { mark: change.change, fields: change.change === "changed" ? change.fields : [] });
  }
  /** The line of a unit or a topic, and its fields that change. */
  const line = (id: string, content: React.ReactNode) => {
    const change = changes.get(id);
    return (
      <>
        <p className="outline-line" data-mark={change?.mark}>
          {content}
          {change && <Change change={change.mark} />}
        </p>
        {change && <Fields fields={change.fields} />}
      </>
    );
  };

  const topics = course.units.flatMap((unit) => unit.topics).length;
  return (
    <div className="proposal-box">
      <p className="proposal-row">
        <CourseLogo track={course.track} level={course.level} preview={course} />
        <span className="proposal-name">{courseName(course, proposal.curriculum)}</span>
        <span className="proposal-note">
          {course.outline.length
            ? t("proposal.sketch", { outline: course.outline.join(", ") })
            : t("proposal.size", {
                units: t("proposal.units", { count: course.units.length }),
                topics: t("proposal.topics", { count: topics }),
              })}
        </span>
      </p>
      <Relations course={course} data={proposal.curriculum} />
      {course.fromZero && <p className="proposal-note">{t("proposal.fromZero")}</p>}
      <Fields fields={own} />
      {course.units.length > 0 && (
        <ul className="outline">
          {course.units.map((unit) => (
            <li key={unit.id}>
              {line(unit.id, <span className="proposal-name">{unit.name}</span>)}
              <ul className="outline-topics">
                {unit.topics.map((topic) => (
                  <li key={topic.id}>
                    {line(
                      topic.id,
                      <>
                        <Size size={sizeOf(topic)} depth={topic.depth} />
                        <span>{topic.name}</span>
                      </>,
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <div>
          <p className="proposal-note">{t("proposal.removed")}</p>
          <ul className="outline-topics">
            {removed.map(({ id, name }) => (
              <li key={id}>
                <del className="outline-line" data-mark="removed">
                  {name}
                </del>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Size({ size, depth }: { size: number | string; depth: number }) {
  const { t } = useTranslation("settings");
  const text = t("proposal.sizeDepth", { size, depth });
  return (
    <span className="chip chip-neutral outline-size" role="img" aria-label={text} title={text}>
      {size} · {depth}
    </span>
  );
}
