import buildIcon from "@fluentui/svg-icons/icons/wrench_20_regular.svg?raw";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { weeklyTarget, type Course, type CurriculumProgress } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { TabPanel, Tabs } from "../../common/Tabs";
import { Asks } from "../common/Asks";
import { isSketch } from "../lib/roadmap";
import { courseHeadline, trackScope, type TrackInfo } from "../lib/syllabus";
import { localDate } from "../lib/time";
import { OriginLine } from "../paths/OriginLine";
import "./course.css";
import { CourseLogo } from "./CourseLogo";
import { CourseSummary } from "./CourseSummary";
import { CourseUnits } from "./CourseUnits";
import { ManualLink } from "./links";
import { Facts } from "./TopicRow";

const COURSES = "syllabus-courses";

/** The chosen track: what it is for, and its courses, each down to its topics. */
export function TrackDetail({ info, progress, onBuild }: { info: TrackInfo; progress: CurriculumProgress | undefined; onBuild: () => void }) {
  const { t, i18n } = useTranslation("settings");
  const { track, courses, shown, next } = info;
  const [level, setLevel] = useState(shown?.level);
  const course = courses.find((each) => each.level === level) ?? courses.at(0);
  const nameOf = (each: Course) => each.name || t("curriculum.course", { level: each.level });
  const origin = progress?.origins?.[track.id];
  const facts: [string, ReactNode][] = [
    [t("curriculum.goal"), track.goal || "—"],
    [
      t("curriculum.rhythm"),
      [
        t("curriculum.perWeek", { count: weeklyTarget(track) }),
        trackScope(t, track),
        t("curriculum.exercises", { count: progress?.tracks[track.id]?.exercises ?? 0 }),
      ].join(" · "),
    ],
    [t("curriculum.deadline"), track.deadline && localDate(track.deadline).toLocaleDateString(i18n.language, { dateStyle: "long" })],
    [t("curriculum.spokenGoal"), track.targetLanguage && track.spokenGoal && t(`spokenGoals.${track.spokenGoal}`, { ns: "catalog" })],
    [t("curriculum.source"), course?.source],
    [t("curriculum.why"), course?.why],
  ];
  const content = course && (
    <div className="track-course">
      {isSketch(course) ? <Sketch course={course} /> : <Built course={course} progress={progress} />}
    </div>
  );
  return (
    <section aria-label={t("curriculum.courseOf", { name: track.name })} className="track-detail rise-list">
      <header className="track-detail-header">
        <CourseLogo track={track.id} level={course?.level} size="xl" />
        <div className="track-detail-name">
          <h2>{track.name}</h2>
          <p className="syllabus-note">{course ? courseHeadline(t, course, progress) : t("curriculum.noCourse")}</p>
          {origin && <OriginLine {...origin} />}
        </div>
        {course && <ManualLink course={course} progress={progress} />}
      </header>
      <Disclosure summary={t("curriculum.detailsSummary")} summaryClassName="syllabus-note">
        <Facts facts={facts} />
      </Disclosure>
      {!course && (
        <div className="track-detail-none">
          {t("curriculum.noCourseYet")}
          {next !== null && (
            <Asks>
              <Button className="button button-small" onClick={onBuild}>
                <Icon svg={buildIcon} />
                {t("curriculum.build", { level: next })}
              </Button>
            </Asks>
          )}
        </div>
      )}
      {course && courses.length > 1 ? (
        <div>
          <Tabs
            id={COURSES}
            label={t("curriculum.courseTabs")}
            tabs={courses.map((each) => ({ value: String(each.level), label: nameOf(each) }))}
            value={String(course.level)}
            onChange={(value) => setLevel(Number(value))}
          />
          <TabPanel key={course.level} tabs={COURSES} value={String(course.level)} shown focusable={isSketch(course)}>
            {content}
          </TabPanel>
        </div>
      ) : (
        content
      )}
    </section>
  );
}

function Built({ course, progress }: { course: Course; progress: CurriculumProgress | undefined }) {
  return (
    <>
      <CourseSummary course={course} progress={progress?.topics} />
      <CourseUnits course={course} progress={progress?.topics} />
    </>
  );
}

function Sketch({ course }: { course: Course }) {
  const { t } = useTranslation("settings");
  return (
    <section aria-label={t("curriculum.sketchLabel")} className="syllabus-unit">
      <header>
        <h3>{t("curriculum.outline")}</h3>
        <span className="syllabus-note">{t("curriculum.notBuilt")}</span>
      </header>
      <ol className="syllabus-list syllabus-outline">
        {course.outline.map((topic) => (
          <li key={topic}>{topic}</li>
        ))}
      </ol>
    </section>
  );
}
