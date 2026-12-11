import { useTranslation } from "react-i18next";
import { usePrefs } from "./usePrefs";

/** RF-44: whether a meeting chimes when someone asks me something. */
export function Copilot() {
  const { t } = useTranslation();
  const { view, change } = usePrefs();
  if (!view) return null;
  return (
    <section className="settings-group" aria-label={t("meetingCopilot.settings.title")}>
      <h2>{t("meetingCopilot.settings.title")}</h2>
      <label className="settings-check">
        <input
          type="checkbox"
          role="switch"
          aria-describedby="question-chime-help"
          checked={view.settings.questionChime}
          onChange={(e) => change({ questionChime: e.target.checked })}
        />
        {t("meetingCopilot.settings.chime")}
      </label>
      <p id="question-chime-help" className="settings-hint">
        {t("meetingCopilot.settings.chimeHelp")}
      </p>
    </section>
  );
}
