// A course at a glance: the designer's intro, written for the student, and what it covers. Units and topics come from
// the syllabus, so they always match it.
import chatIcon from "@fluentui/svg-icons/icons/chat_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course, Curriculum, Exercise } from "studyaid-client/api";
import { Icon } from "../../common/Icon";
import { courseName, designerLink } from "../lib/roadmap";
import "./pieces.css";
import { useCurriculum } from "./useCurriculum";

/** The course's intro and the way to change the course. */
export function CourseAbout({ course, data }: { course: Course; data: Curriculum }) {
  const { t } = useTranslation("home");
  // How a language is said can't be judged here: speaking it is practised outside.
  const teaches = Boolean(data.tracks.find(({ id }) => id === course.track)?.targetLanguage);
  return (
    <div className="course-about">
      {course.intro && <p className="course-about-text">{course.intro}</p>}
      {teaches && <p className="course-about-note">{t("courseIntro.speakOutside")}</p>}
      <Link className="button button-small" to={designerLink(t("courseIntro.ask", { name: courseName(course, data) }))}>
        <Icon svg={chatIcon} />
        {t("courseIntro.askButton")}
      </Link>
    </div>
  );
}

/** The welcome to a course: CourseAbout, then each unit with its goal and the names of its topics. */
export function CourseIntro({ course, data }: { course: Course; data: Curriculum }) {
  const { t } = useTranslation("home");
  return (
    <section aria-label={t("courseIntro.label")} className="panel course-intro">
      <h2>{t("courseIntro.title", { name: courseName(course, data) })}</h2>
      <CourseAbout course={course} data={data} />
      <h3 className="course-intro-heading">{t("courseIntro.willLearn")}</h3>
      <ol className="course-intro-units">
        {course.units.map((unit) => (
          <li key={unit.id}>
            <span className="course-intro-unit">{unit.name}</span>
            {unit.goal && <span>{unit.goal}</span>}
            <span>
              {unit.topics
                .filter((topic) => !topic.retired)
                .map((topic) => topic.name)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The CourseIntro of the course that holds the exercise's main topic, once the syllabus is there. */
export function ExerciseCourseIntro({ exercise }: { exercise: Exercise }) {
  const { data } = useCurriculum();
  const main = exercise.topics.find(({ role }) => role === "main")?.id;
  const course = data?.courses.find(({ units }) => units.some(({ topics }) => topics.some(({ id }) => id === main)));
  return data && course ? <CourseIntro course={course} data={data} /> : null;
}
