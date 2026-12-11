import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { setStudyReminder, studyGoals, type Settings, type StudyGoals } from "../api/settings";
import type { Save } from "./Settings";

/** RF-60: the study reminder by studyAid's goals, with this week as studyAid last said it. */
export function StudyReminder({ settings, save }: { settings: Settings; save: Save }) {
  const { t } = useTranslation();
  const [week, setWeek] = useState<StudyGoals | null | undefined>(undefined);
  useEffect(() => {
    studyGoals().then(setWeek, () => setWeek(null));
  }, []);
  const change = (reminder: boolean, goals: boolean) =>
    save({ study: { reminder, goals } }, () => setStudyReminder(reminder, goals));
  const { reminder, goals } = settings.study;
  const progress = week?.progress;
  const done = progress
    ? t(progress.hours ? "studyaid.settings.weekHours" : "studyaid.settings.weekExercises", {
        done: Math.round(progress.done),
        target: Math.round(progress.target),
      })
    : t("studyaid.settings.noGoal");
  const line = week
    ? `${done} ${t("studyaid.settings.pending", { exercises: week.pending, reviews: week.reviews })}`
    : t("studyaid.settings.unread");
  return (
    <fieldset className="settings-group">
      <legend>{t("studyaid.settings.legend")}</legend>
      <label className="settings-check">
        <input type="checkbox" checked={reminder} onChange={(e) => change(e.target.checked, goals)} />
        {t("studyaid.settings.reminder")}
      </label>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={goals}
          disabled={!reminder}
          onChange={(e) => change(reminder, e.target.checked)}
        />
        {t("studyaid.settings.goals")}
      </label>
      {week !== undefined && (
        <p className="settings-hint" role="status">
          {line}
        </p>
      )}
      <p className="settings-hint">{t("studyaid.settings.reminderHint")}</p>
    </fieldset>
  );
}
