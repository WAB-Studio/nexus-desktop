import { useTranslation } from "react-i18next";
import { MAIN_PART } from "studyaid-client/exercise";
import Conversation from "../conversation/Conversation";
import { useExercise } from "../contracts";
import { Unheard } from "../submission/Report";

/** Where the work is talking: the conversation is all of it, and is submitted as any other work. */
export default function SpeakTab() {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { submission } = useExercise().detail;
  return (
    <section aria-label={t("uiLabels.speak", { ns: "catalog" })} className="speak">
      <Conversation unable={<Unheard part={MAIN_PART} what="say" />}>
        {submission?.state === "none" && <p className="talk-quiet">{t("speak.submitHint", { submit: t("uiLabels.submit", { ns: "catalog" }) })}</p>}
      </Conversation>
    </section>
  );
}
