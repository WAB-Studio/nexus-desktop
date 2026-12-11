import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { setStudyReminder, studyGoals, type Settings, type StudyGoals } from "../api/settings";
import { Switch } from "../common/Switch";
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
      <Switch label={t("studyaid.settings.reminder")} checked={reminder} onChange={(on) => change(on, goals)} />
      <Switch
        label={t("studyaid.settings.goals")}
        checked={goals}
        disabled={!reminder}
        onChange={(on) => change(reminder, on)}
      />
      {week !== undefined && (
        <p className="settings-hint" role="status">
          {line}
        </p>
      )}
    </fieldset>
  );
}
