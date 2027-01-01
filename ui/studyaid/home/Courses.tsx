import checkIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import pinIcon from "@fluentui/svg-icons/icons/pin_16_regular.svg?raw";
import type { TFunction } from "i18next";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CourseView } from "studyaid-client/api";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { CourseLogo } from "../curriculum/CourseLogo";
import { Bar, DepthBars } from "../curriculum/Progress";
import { useFocus, useTrackColor } from "../curriculum/useCurriculum";
import { courseLine, practicedLine } from "../lib/courseLine";
import { percent, waitingText } from "../lib/syllabus";

/** The tracks in course with how far each is, those out of focus with why they wait, and those completed. `children`, over
 * them: that one was finished. */
export function Courses({ children }: { children?: ReactNode }) {
  const { t } = useTranslation("home");
  const id = useId();
  const { data, error, refetch } = useFocus();
  const views = data?.flatMap(({ tracks }) => tracks) ?? [];
  const inFocus = views.filter((course) => course.inFocus);
  const others = views.filter((course) => !course.inFocus && !course.completed);
  const completed = views.filter((course) => course.completed);
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("courses.heading")}</h2>
      </div>
      {children}
      {!data && (error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="lines" />)}
      {data && inFocus.length === 0 && <p className="view-message">{t("courses.nothingInCourse")}</p>}
      {inFocus.length > 0 && (
        <ul className="home-courses rise-list">
          {inFocus.map((course) => (
            <CourseInFocus key={course.track} course={course} />
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <Disclosure className="home-others" summary={`${t("courses.outOfFocus")} · ${others.length}`}>
          <ul>
            {others.map((course) => (
              <li key={course.track}>
                <CourseLogo track={course.track} level={course.level} />
                <span>
                  {course.name}
                  <span className="home-note">{waits(t, course)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      {completed.length > 0 && (
        <>
          <h3 className="home-completed">{t("courses.completed")}</h3>
          <ul className="home-done">
            {completed.map(({ track, name, level }) => (
              <li key={track}>
                <Icon svg={checkIcon} small />
                {name}
                <span className="home-note">{t("courses.courseLevel", { level })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function waits(t: TFunction, { waiting, level, progress }: CourseView) {
  if (waiting) return waitingText(t, waiting);
  return level === null ? t("courses.noCourse") : t("courses.courseShort", { level, percent: percent(progress) });
}

/** Its topics not done yet show how far each got: one practised below its depth is still at 0 % in the course's. */
function CourseInFocus({ course }: { course: CourseView }) {
  const { t } = useTranslation("home");
  const { track, name, level, pinned, progress, practiced } = course;
  const color = useTrackColor(track);
  const say = (key: string, options: Record<string, unknown>) => t(key, options);
  const line = courseLine(say, course, percent(progress));
  return (
    <li className="home-course">
      <div className="home-course-name">
        <CourseLogo track={track} level={level} />
        <span>{name}</span>
        {pinned && (
          <span role="img" aria-label={t("courses.pinned")} title={t("courses.pinned")}>
            <Icon svg={pinIcon} small />
          </span>
        )}
        {level !== null && <span className="home-course-share">{percent(progress)}</span>}
      </div>
      {level !== null && <Bar value={progress} label={line.bar} color={color} />}
      <span className="home-note">{level === null ? t("courses.noCourse") : `${t("courses.courseLevel", { level })} · ${line.text}`}</span>
      {practiced.length > 0 && (
        <ul className="home-topics">
          {practiced.map((topic) => (
            <li key={topic.id}>
              <span title={topic.name}>{topic.name}</span>
              <DepthBars reached={topic.reached} of={topic.depth} color={color} label={practicedLine(say, topic)} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
