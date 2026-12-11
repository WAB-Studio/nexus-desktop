import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingRecordingDefaults, setMeetingRecordingDefaults, type RecordingDefaults } from "../api/meetings";
import { DEFAULT_MIC, NO_MIC, rememberedMic, toDefaults } from "./choice";
import { useDevices } from "./meter";
import { Picker } from "./Picker";
import { Saving } from "../common/Button";
import { Skeleton } from "../common/Skeleton";

const ALL = "";

/** Settings › Meetings › Recording: what "Record a meeting" starts with (each Start also remembers its choices). */
export function RecordingSettings() {
  const { t } = useTranslation();
  const { sources, mics } = useDevices();
  const [defaults, setDefaults] = useState<RecordingDefaults | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(0);
  useEffect(() => {
    meetingRecordingDefaults().then(setDefaults, () => setFailed(true));
  }, []);
  if (!defaults) return failed ? null : <Skeleton shape="lines" count={3} />;

  const programs = [...new Set([...sources.map((s) => s.name), ...(defaults.program ? [defaults.program] : [])])].sort();
  const mic = rememberedMic(defaults);
  const save = (next: RecordingDefaults) => {
    setDefaults(next);
    setSaved(false);
    setSaving((count) => count + 1);
    setMeetingRecordingDefaults(next)
      .then(
        () => {
          setFailed(false);
          setSaved(true);
        },
        () => setFailed(true),
      )
      .finally(() => setSaving((count) => count - 1));

  };

  return (
    <fieldset className="settings-group" aria-label={t("meetings.settings.recording")}>
      <p className="settings-hint">{t("meetings.settings.recordingHelp")}</p>
      <label className="settings-field">
        {t("meetings.recorder.others")}
        <Picker
          disabled={saving > 0}
          label={t("meetings.recorder.others")}
          value={defaults.program ?? ALL}
          onChange={(value) => save({ ...defaults, program: value || null })}
          choices={[
            { value: ALL, label: t("meetings.recorder.allAudio") },
            ...programs.map((name) => ({ value: name, label: name })),
          ]}
        />
      </label>
      <label className="settings-field">
        {t("meetings.recorder.me")}
        <Picker
          disabled={saving > 0}
          label={t("meetings.recorder.me")}
          value={mic}
          onChange={(value) => save(toDefaults(defaults.program, value, mics))}
          choices={[
            { value: NO_MIC, label: t("meetings.recorder.noMic") },
            { value: DEFAULT_MIC, label: t("meetings.recorder.defaultOnly") },
            ...(defaults.mic.kind === "device" && !mics.some((m) => m.id === mic)
              ? [{ value: mic, label: defaults.mic.name }]
              : []),
            ...mics.filter((m) => !m.default).map((m) => ({ value: m.id, label: m.name })),
          ]}
        />
      </label>
      {/* The same lines as the rest of Settings: a failure in the error color, else "Saved." after a change. */}
      {saving > 0 ? (
        <Saving />
      ) : failed ? (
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
