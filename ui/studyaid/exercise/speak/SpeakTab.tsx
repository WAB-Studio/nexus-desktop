import { useTranslation } from "react-i18next";
import { MAIN_PART } from "studyaid-client/exercise";
import { MAIN_SECTION, TABS } from "studyaid-client/views";
import { usePhone } from "../../../common/usePhone";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { workPanel } from "../../lib/markdownSections";
import Conversation from "../conversation/Conversation";
import { useExercise, type TabProps } from "../contracts";
import { useFile } from "../files";
import { ProblemTitle } from "../start/ProblemTitle";
import { Unheard } from "../submission/Report";

/** Where the work is talking: the conversation is all of it, and is submitted as any other work. */
export default function SpeakTab({ active }: TabProps) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { submission } = useExercise().detail;
  return (
    <section aria-label={t("uiLabels.speak", { ns: "catalog" })} className="speak">
      <Conversation shown={active} before={usePhone() && <Briefing />} unable={<Unheard part={MAIN_PART} what="say" />}>
        {submission?.state === "none" && <p className="talk-quiet">{t("speak.submitHint", { submit: t("uiLabels.submit", { ns: "catalog" }) })}</p>}
      </Conversation>
    </section>
  );
}

/** What they are to get from it. It is beside the conversation where there is room; on a phone it goes up with what is said. */
function Briefing() {
  const { t } = useTranslation("catalog");
  const { text } = useFile(TABS["start-here"].file!);
  const problem = text && workPanel(text)?.problem;
  if (!problem) return null;
  return (
    <div className="problem-box">
      <ProblemTitle>{t(`sections.${MAIN_SECTION}`)}</ProblemTitle>
      <StudyMarkdown text={problem} />
    </div>
  );
}
