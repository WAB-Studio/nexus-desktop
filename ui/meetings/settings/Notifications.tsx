import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingNotification, setMeetingNotification } from "../../api/meetings";
import { Switch } from "../../common/Switch";
import { usePrefs } from "./usePrefs";

/** The recording notification while a meeting records, and RF-44's chime when someone asks me something. */
export function Notifications() {
  const { t } = useTranslation();
  const { view, change } = usePrefs();
  const [recording, setRecording] = useState<boolean | null>(null);
  useEffect(() => {
    meetingNotification().then(setRecording, () => {});
  }, []);
  return (
    <section className="settings-group" aria-label={t("meetingsSettings.general.notifications")}>
      <h2>{t("meetingsSettings.general.notifications")}</h2>
      {recording !== null && (
        <Switch
          label={t("meetingsSettings.general.recordingNotification")}
          checked={recording}
          onChange={(on) => {
            setRecording(on);
            setMeetingNotification(on).catch(() => setRecording(!on));
          }}
        />
      )}
      {view && (
        <Switch
          label={t("meetingCopilot.settings.chime")}
          checked={view.settings.questionChime}
          onChange={(questionChime) => change({ questionChime })}
        />
      )}
    </section>
  );
}
