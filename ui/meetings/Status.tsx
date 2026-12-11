import { useTranslation } from "react-i18next";
import { deleteMeeting, pauseMeeting, stopMeeting } from "../api/meetings";
import { approveMeeting } from "../api/meetingsSettings";
import "./dot.css";
import { clock, elapsed, SAVED_SHOWN_MS, useClock, useMeetingName, useNow } from "./live";
import { ActionButton } from "../common/Button";

/** A recording too short to process unasked keeps its question this long. */
const SHORT_SHOWN_MS = 30_000;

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
          {detail && <p className="meeting-prompt-detail">{detail}</p>}
          <div className="meeting-prompt-actions">
            {stage.paused && (
              <ActionButton className="primary" action={() => pauseMeeting(meeting.id, false).catch(() => {})}>
                {t("meetings.recorder.resume")}
              </ActionButton>
            )}
            <ActionButton className="danger" action={() => stopMeeting(meeting.id).catch(() => {})}>
              {t("meetings.stop")}
            </ActionButton>
          </div>
        </section>
      );
    if (stage.kind !== "processing" || !stage.ended_at_ms) return null;
    // R5-18: too short to process unasked, it waits for the person: ask here, for longer, instead of "processing".
    const short = stage.short && stage.step === "approval";
    if (time - stage.ended_at_ms >= (short ? SHORT_SHOWN_MS : SAVED_SHOWN_MS)) return null;
    return (
      <section key={meeting.id} className="meeting-prompt" role="status">
        <p className="meeting-prompt-question">
          {short
            ? t("meetings.status.short", { seconds: Math.round(stage.duration_ms / 1000) })
            : t("meetings.status.saved")}
        </p>
        {detail && <p className="meeting-prompt-detail">{detail}</p>}
        {short && (
          <div className="meeting-prompt-actions">
            <ActionButton className="primary" action={() => approveMeeting(meeting.id).catch(() => {})}>
              {t("meetingsSettings.approval.process")}
            </ActionButton>
            <ActionButton action={() => deleteMeeting(meeting.id).catch(() => {})}>
              {t("meetingsSettings.approval.discard")}
            </ActionButton>

          </div>
        )}
      </section>
    );
    return null;
  });
}
