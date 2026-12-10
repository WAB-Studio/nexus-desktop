import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import type { PastMeeting } from "../api/meetings";
import { saveMeetingCorrection, type CorrectionScope, type MatchMode } from "../api/meetingsSettings";

interface Props {
  meeting: PastMeeting;
  /** The words selected in the transcript. */
  wrong: string;
  /** `true`: the correction was added; the transcript and summary are read again. */
  onDone: (saved: boolean) => void;
}

/** "Correct…" from the transcript: adds a correction as Settings › Meetings › Corrections does, for this meeting by
 * default, one of its labels or every meeting. */
export function CorrectWord({ meeting, wrong: selected, onDone }: Props) {
  const { t } = useTranslation();
  const [wrong, setWrong] = useState(selected);
  const [right, setRight] = useState("");
  const [where, setWhere] = useState("meeting");
  const [mode, setMode] = useState<MatchMode>("ignore_case");
  const [error, setError] = useState<string | null>(null);
  const scope = (): CorrectionScope =>
    where === "meeting"
      ? { kind: "meeting", id: meeting.id }
      : where === "everywhere"
        ? { kind: "everywhere" }
        : { kind: "label", path: where.slice("label:".length) };
  const ready = wrong.trim() !== "" && right.trim() !== "";

  return (
    <form
      className="meetings-correct"
      aria-label={t("meetings.correct.title")}
      onKeyDown={(event) => {
        if (event.key === "Escape") onDone(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        saveMeetingCorrection({ id: crypto.randomUUID(), wrong: wrong.trim(), right: right.trim(), match_mode: mode, scope: scope() }).then(
          () => onDone(true),
          (e) => setError(errorCode(e)),
        );
      }}
    >
      <label className="meetings-field">
        <span className="meetings-label">{t("meetingsSettings.corrections.wrong")}</span>
        <input className="meetings-select" value={wrong} onChange={(e) => setWrong(e.target.value)} />
      </label>
      <label className="meetings-field">
        <span className="meetings-label">{t("meetingsSettings.corrections.right")}</span>
        <input className="meetings-select" autoFocus value={right} onChange={(e) => setRight(e.target.value)} />
      </label>
      <label className="meetings-field">
        <span className="meetings-label">{t("meetingsSettings.corrections.where")}</span>
        <select className="meetings-select" value={where} onChange={(e) => setWhere(e.target.value)}>
          <option value="meeting">{t("meetings.correct.thisMeeting")}</option>
          {meeting.labels.map((path) => (
            <option key={path} value={`label:${path}`}>
              #{path.split("/").join(" › ")}
            </option>
          ))}
          <option value="everywhere">{t("meetingsSettings.corrections.everywhere")}</option>
        </select>
      </label>
      <label className="meetings-field">
        <span className="meetings-label">{t("meetingsSettings.corrections.match")}</span>
        <select className="meetings-select" value={mode} onChange={(e) => setMode(e.target.value as MatchMode)}>
          <option value="ignore_case">{t("meetingsSettings.corrections.modes.ignore_case")}</option>
          <option value="exact">{t("meetingsSettings.corrections.modes.exact")}</option>
        </select>
      </label>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetingsSettings.errors.${error}`, { defaultValue: t("meetingsSettings.errors.failed") })}
        </p>
      )}
      <div className="meetings-confirm">
        <button className="meetings-button primary" disabled={!ready}>
          {t("meetings.correct.save")}
        </button>
        <button type="button" className="meetings-text-button" onClick={() => onDone(false)}>
          {t("window.cancel")}
        </button>
      </div>
    </form>
  );
}
