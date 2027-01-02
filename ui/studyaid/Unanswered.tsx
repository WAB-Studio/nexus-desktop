import { useTranslation } from "react-i18next";
import { ActionButton } from "../common/Button";
import { stopFlow, useRunningFlows } from "./data/flows";

/** What the student waits for needs a computer of theirs, and none answers: it goes on by itself, or they stop it. */
export function Unanswered() {
  const { t } = useTranslation("common");
  const waiting = useRunningFlows().filter(({ unanswered }) => unanswered);
  if (!waiting.length) return null;
  return (
    <div className="study-banner" role="status">
      {t("unanswered.text")}
      <div className="row-actions">
        <ActionButton className="button button-small" action={() => Promise.allSettled(waiting.map(({ id }) => stopFlow(id)))}>
          {t("unanswered.stop")}
        </ActionButton>
      </div>
    </div>
  );
}
