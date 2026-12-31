// What a published path holds, for its page and for whoever is about to publish it. Its texts are another student's:
// plain text, never Markdown.
import { useTranslation } from "react-i18next";
import type { PathDraft, PublicCourse, PublicTopic } from "studyaid-client/community";
import { LANGUAGE_NAMES } from "studyaid-client/exercise";
import { Disclosure } from "../../common/Disclosure";
import "../curriculum/course.css";
import "../curriculum/curriculum.css";
import { Facts } from "../curriculum/TopicRow";
import { languageName } from "../keyboard/typing";
import { DEPTH_NAMES, percent } from "../lib/syllabus";
import "./paths.css";

type Contents = Pick<PathDraft, "kinds" | "languages" | "targetLanguage" | "built">;

/** How it is practised and its courses, each down to its topics. `page`: on its own page, where the
 * courses start unfolded and their names are the headings under the title. */
export function PathContents({ path, page = false }: { path: Contents; page?: boolean }) {
  const { t } = useTranslation(["paths", "catalog"]);
  const { kinds, languages, targetLanguage, built } = path;
  const weight = kinds.reduce((sum, kind) => sum + kind.weight, 0);
  const practice = [...kinds]
    .sort((a, b) => b.weight - a.weight)
    .map((each) => `${t(`catalog:kinds.${each.kind}`, { defaultValue: each.kind })} ${percent(each.weight / weight)}`);
  const names = new Map(built.flatMap(({ units }) => units.flatMap(({ topics }) => topics.map(({ id, name }) => [id, name]))));
  return (
    <>
      <Facts
        facts={[
          [t("path.practice"), practice.join(" · ")],
          [t("path.languages"), languages.map((language) => LANGUAGE_NAMES[language] ?? language).join(", ")],
          [t("path.targetLanguage"), targetLanguage && languageName(targetLanguage)],
        ]}
      />
      {built.map((course) => (
        <Course key={course.level} course={course} names={names} page={page} />
      ))}
    </>
  );
}

function Course({ course, names, page }: { course: PublicCourse; names: Map<string, string>; page: boolean }) {
  const { t } = useTranslation("settings");
  const { units, outline } = course;
  const topics = units.reduce((sum, unit) => sum + unit.topics.length, 0);
  const [CourseName, UnitName] = page ? (["h2", "h3"] as const) : (["h4", "h5"] as const);
  let number = 0;
  return (
    <Disclosure
      className="path-course"
      open={page}
      summary={
        <>
          <CourseName className="path-course-name">{course.name}</CourseName>
          <span className="path-note">{topics ? t("proposal.topics", { count: topics }) : t("curriculum.sketch")}</span>
        </>
      }
    >
      <div className="path-units">
        {course.source && (
          <p className="path-note">
            {t("curriculum.source")}: {course.source}
          </p>
        )}
        {units.map((unit) => (
          <section key={unit.id} aria-label={unit.name} className="syllabus-unit">
            <UnitName className="path-unit-name">{unit.name}</UnitName>
            <ol className="syllabus-list">
              {unit.topics.map((topic) => (
                <Topic key={topic.id} number={++number} topic={topic} names={names} />
              ))}
            </ol>
          </section>
        ))}
        {outline.length > 0 && (
          <ol className="syllabus-list syllabus-outline">
            {outline.map((name, index) => (
              <li key={index}>{name}</li>
            ))}
          </ol>
        )}
      </div>
    </Disclosure>
  );
}

function Topic({ number, topic, names }: { number: number; topic: PublicTopic; names: Map<string, string> }) {
  const { t } = useTranslation("settings");
  return (
    <li>
      <Disclosure
        summaryClassName="topic-line"
        summary={
          <>
            <span className="topic-number">{number}</span>
            <span className="topic-name">{topic.name}</span>
            <span className="chip chip-neutral">{DEPTH_NAMES[topic.depth]}</span>
          </>
        }
      >
        <div className="topic-more">
          {topic.description && <p>{topic.description}</p>}
          <Facts
            facts={[
              [
                t("curriculum.topic.keyPoints"),
                topic.key_points.length > 0 && (
                  <ol>
                    {topic.key_points.map((point, index) => (
                      <li key={index}>{point}</li>
                    ))}
                  </ol>
                ),
              ],
              [t("curriculum.topic.requires"), topic.requires.map((id) => names.get(id) ?? id).join(", ")],
              [t("curriculum.source"), topic.source_ref],
            ]}
          />
        </div>
      </Disclosure>
    </li>
  );
}
