import { useTranslation } from "react-i18next";
import { setStudyReminder, type Settings } from "../api/settings";
import type { Save } from "./Settings";

/** RF-45: the reminder after days without a studyAid session. */
export function StudyReminder({ settings, save }: { settings: Settings; save: Save }) {
  const { t } = useTranslation();
  const change = (reminder: boolean, reminderDays: number) => {
    if (!Number.isInteger(reminderDays) || reminderDays < 1 || reminderDays > 30) return;
    save({ study: { reminder, reminderDays } }, () => setStudyReminder(reminder, reminderDays));
  };
  const { reminder, reminderDays } = settings.study;
  return (
    <fieldset className="settings-group">
      <legend>{t("studyaid.settings.legend")}</legend>
      <label className="settings-check">
        <input type="checkbox" checked={reminder} onChange={(e) => change(e.target.checked, reminderDays)} />
        {t("studyaid.settings.reminder")}
      </label>
      <label className="settings-field">
        {t("studyaid.settings.days")}
        <input
          type="number"
          className="settings-input"
          min={1}
          max={30}
          value={reminderDays}
          disabled={!reminder}
          onChange={(e) => change(reminder, e.target.valueAsNumber)}
        />
      </label>
      <p className="settings-hint">{t("studyaid.settings.reminderHint")}</p>
    </fieldset>
  );
}
