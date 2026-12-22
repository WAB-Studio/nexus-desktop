import { useId } from "react";
import { useTranslation } from "react-i18next";
import { CASE_SECTION, CONTEXT_SECTION, MAIN_SECTION, splitSections } from "studyaid-client/views";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { sectionKey } from "../../lib/markdownSections";
import { ProblemTitle } from "./ProblemTitle";

/** The statement: its context, its problem highlighted, and whatever else an older one has. The headings the app knows
 * show in the student's language, whichever they were written in. */
export function Readme({ text }: { text: string }) {
  const { t } = useTranslation("catalog");
  const title = useId();
  const { preamble, sections: written } = splitSections(text);
  const sections = written.map((section) => {
    const key = sectionKey(section.title);
    return { ...section, key, title: key ? t(`sections.${key}`) : section.title };
  });
  // The header has the title already.
  const intro = preamble.replace(/^# .*(\n|$)/, "").trim();
  const [context, problem, real] = [CONTEXT_SECTION, MAIN_SECTION, CASE_SECTION].map((key) => sections.find((section) => section.key === key));
  const plain = (section: (typeof sections)[number] | undefined) =>
    section && (
      <section aria-label={section.title}>
        <h2>{section.title}</h2>
        <StudyMarkdown text={section.body} />
      </section>
    );
  return (
    <>
      {intro && <StudyMarkdown text={intro} />}
      {plain(context)}
      {problem && (
        <section aria-labelledby={title} className="problem-box">
          <ProblemTitle id={title}>{problem.title}</ProblemTitle>
          <StudyMarkdown text={problem.body} />
        </section>
      )}
      {plain(real)}
      {sections
        .filter((section) => ![context, problem, real].includes(section))
        .map((section, index) => (
          <section key={index} aria-label={section.title} className="statement-more">
            <h3>{section.title}</h3>
            <StudyMarkdown text={section.body} />
          </section>
        ))}
    </>
  );
}
