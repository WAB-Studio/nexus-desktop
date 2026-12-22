import { useTranslation } from "react-i18next";
import type { Course, Curriculum } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { courseName } from "../lib/roadmap";
import { allTopics } from "../lib/syllabus";
import "./pieces.css";

/** What a course waits for and what it goes with, as chips, with the names `data` gives them. */
export function Relations({ course, data }: { course: Course; data: Curriculum }) {
  const { t } = useTranslation("home");
  const name = (entry: string) => {
    const other = data.courses.find((each) => courseKey(each) === entry);
    return other ? courseName(other, data) : (allTopics(data).find(({ id }) => id === entry)?.name ?? entry);
  };
  const chips = [
    ...course.after.map((entry) => t("courseActions.after", { name: name(entry) })),
    ...course.alongside.map((entry) => t("courseActions.with", { name: name(entry) })),
  ];
  if (!chips.length) return null;
  return (
    <span className="relations">
      {chips.map((text) => (
        <span key={text} className="chip chip-outline">
          {text}
        </span>
      ))}
    </span>
  );
}
