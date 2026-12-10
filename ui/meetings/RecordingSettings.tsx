import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingRecordingDefaults, setMeetingRecordingDefaults, type RecordingDefaults } from "../api/meetings";
import { DEFAULT_MIC, NO_MIC, rememberedMic, toDefaults } from "./choice";
import { useDevices } from "./meter";

const ALL = "";
const LANGUAGES = ["multi", "es", "en"] as const;

/** Settings › Meetings › Recording: what "Record a meeting" starts with (each Start also remembers its choices). */
export function RecordingSettings() {
  const { t } = useTranslation();
  const { sources, mics } = useDevices();
  const [defaults, setDefaults] = useState<RecordingDefaults | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    meetingRecordingDefaults().then(setDefaults, () => setFailed(true));
  }, []);
  if (!defaults) return null;

  const programs = [...new Set([...sources.map((s) => s.name), ...(defaults.program ? [defaults.program] : [])])].sort();
  const mic = rememberedMic(defaults);
  const save = (next: RecordingDefaults) => {
    setDefaults(next);
    setMeetingRecordingDefaults(next).then(() => setFailed(false), () => setFailed(true));
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("meetings.settings.recording")}</legend>
      <p className="settings-hint">{t("meetings.settings.recordingHelp")}</p>
      <label className="settings-field">
        {t("meetings.recorder.others")}
        <select
          className="settings-input"
          value={defaults.program ?? ALL}
          onChange={(event) => save({ ...defaults, program: event.target.value || null })}
        >
          <option value={ALL}>{t("meetings.recorder.allAudio")}</option>
          {programs.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="settings-field">
        {t("meetings.recorder.me")}
        <select
          className="settings-input"
          value={mic}
          onChange={(event) => save(toDefaults(defaults.program, event.target.value, mics, defaults.language))}
        >
          <option value={NO_MIC}>{t("meetings.recorder.noMic")}</option>
          <option value={DEFAULT_MIC}>{t("meetings.recorder.defaultOnly")}</option>
          {defaults.mic.kind === "device" && !mics.some((m) => m.id === mic) && (
            <option value={mic}>{defaults.mic.name}</option>
          )}
          {mics
            .filter((m) => !m.default)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </select>
      </label>
      <label className="settings-field">
        {t("meetings.recorder.language")}
        <select
          className="settings-input"
          value={defaults.language ?? "multi"}
          onChange={(event) =>
            save({ ...defaults, language: event.target.value === "multi" ? null : event.target.value })
          }
        >
          {LANGUAGES.map((code) => (
            <option key={code} value={code}>
              {t(`meetings.recorder.languages.${code}`)}
            </option>
          ))}
        </select>
      </label>
      {failed && <p className="settings-hint">{t("meetings.settings.recordingFailed")}</p>}
    </fieldset>
  );
}
