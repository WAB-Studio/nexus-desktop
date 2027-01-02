import { useTranslation } from "react-i18next";
import { Asks } from "../common/Asks";
import { DesignerPanel } from "../designer/DesignerPanel";
import { UsageLimit } from "./UsageLimit";

/** A new student's first screen: a conversation with the course designer, for their profile and then their first course. */
export function Welcome() {
  const { t } = useTranslation("home");
  return (
    <div className="welcome rise-list">
      <header>
        <h1>{t("welcome.title")}</h1>
        <p className="view-message">{t("welcome.subtitle")}</p>
      </header>
      <UsageLimit />
      <section aria-label={t("welcome.conversation")} className="welcome-chat">
        <Asks>
          <DesignerPanel welcome />
        </Asks>
      </section>
    </div>
  );
}
