import { useTranslation } from "react-i18next";
import { pauseMeeting, stopMeeting } from "../api/meetings";
import "./dot.css";
import { clock, elapsed, SAVED_SHOWN_MS, useClock, useMeetingName, useNow } from "./live";

/**
 * After "Record" the prompt turns into "Recording… Stop" with the elapsed time, and when the
 * recording ends it says "Saved, processing" for a moment, so it's always clear what happened.
 */
export function Status() {
  const { t } = useTranslation();
  const name = useMeetingName();
  const now = useNow();
  const time = useClock(now.some((m) => m.stage.kind === "recording" || m.stage.kind === "processing"));

  return now.map((meeting) => {
    const { stage } = meeting;
    const detail = name(meeting);
    if (stage.kind === "recording")
      return (
        <section key={meeting.id} className="meeting-prompt" aria-live="polite">
          <p className="meeting-prompt-question">
            {/* R5-29: paused says so here too, with the way to carry on. */}
            {!stage.paused && <span className="meeting-dot" aria-hidden />}{" "}
            {t(stage.paused ? "meetings.status.paused" : "meetings.status.recording")}
            {stage.started_at_ms > 0 && (
              <span className="meeting-prompt-time">{clock(elapsed(stage, time))}</span>
            )}
          </p>
          <p className="meeting-prompt-detail">{detail}</p>
          <div className="meeting-prompt-actions">
            {stage.paused && (
              <button className="primary" onClick={() => pauseMeeting(meeting.id, false).catch(() => {})}>
                {t("meetings.recorder.resume")}
              </button>
            )}
            <button className="danger" onClick={() => stopMeeting(meeting.id).catch(() => {})}>
              {t("meetings.stop")}
            </button>
          </div>
        </section>
      );
    const saved = stage.kind === "processing" && stage.ended_at_ms && time - stage.ended_at_ms < SAVED_SHOWN_MS;
    if (saved)
      return (
        <section key={meeting.id} className="meeting-prompt" role="status">
          <p className="meeting-prompt-question">{t("meetings.status.saved")}</p>
          <p className="meeting-prompt-detail">{detail}</p>
        </section>
      );
    return null;
  });
}
