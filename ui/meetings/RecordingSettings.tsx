import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingRecordingDefaults, setMeetingRecordingDefaults, type RecordingDefaults } from "../api/meetings";
import { DEFAULT_MIC, NO_MIC, rememberedMic, toDefaults } from "./choice";
import { useDevices } from "./meter";

const ALL = "";

/** Settings › Meetings › Recording: what "Record a meeting" starts with (each Start also remembers its choices). */
export function RecordingSettings() {
  const { t } = useTranslation();
  const { sources, mics } = useDevices();
  const [defaults, setDefaults] = useState<RecordingDefaults | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    meetingRecordingDefaults().then(setDefaults, () => setFailed(true));
  }, []);
  if (!defaults) return null;

  const programs = [...new Set([...sources.map((s) => s.name), ...(defaults.program ? [defaults.program] : [])])].sort();
  const mic = rememberedMic(defaults);
  const save = (next: RecordingDefaults) => {
    setDefaults(next);
    setSaved(false);
    setMeetingRecordingDefaults(next).then(
      () => {
        setFailed(false);
        setSaved(true);
      },
      () => setFailed(true),
    );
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
          onChange={(event) => save(toDefaults(defaults.program, event.target.value, mics))}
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
      {/* The same lines as the rest of Settings: a failure in the error color, else "Saved." after a change. */}
      {failed ? (
        <p role="alert" className="settings-error">
          {t("meetings.settings.recordingFailed")}
        </p>
      ) : (
        saved && (
          <p role="status" className="settings-hint">
            {t("settings.saved")}
          </p>
        )
      )}
    </fieldset>
  );
}
