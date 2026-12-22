import { useTranslation } from "react-i18next";
import type { FileContent } from "studyaid-client/api";
import { TABS } from "studyaid-client/views";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { localizeSections } from "../../lib/markdownSections";
import { useExercise } from "../contracts";
import "./start.css";

function SolutionFiles({ which }: { which: (file: FileContent) => boolean }) {
  const { t } = useTranslation("catalog");
  const { solution } = useExercise().center;
  return (
    <div className="statement">
      {solution?.filter(which).map(({ path, content }) => (
        <StudyMarkdown key={path} text={localizeSections(content, (key) => t(`sections.${key}`))} />
      ))}
    </div>
  );
}

export const Solution = () => <SolutionFiles which={({ path }) => path.endsWith(".md")} />;
export const Rubric = () => <SolutionFiles which={({ path }) => path === TABS.rubric.file} />;
