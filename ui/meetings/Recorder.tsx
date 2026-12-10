import { useTranslation } from "react-i18next";
import { answerMeetingPrompt, stopMeeting, type Caption, type CurrentMeeting } from "../api/meetings";
import "./dot.css";
import { clock, isRecording, useCaptions, useClock } from "./live";

/** What records now (RF-27, RF-28, RF-30), like Meeting Transcriber's recorder: a stopwatch, Stop and the captions. */
export function Recorder({ now }: { now: CurrentMeeting[] }) {
  const { t } = useTranslation();
  const captions = useCaptions();
  const live = now.filter((m) => m.stage.kind === "asking" || m.stage.kind === "recording");
  const time = useClock(live.some(isRecording));

  if (live.length === 0) return <p className="meetings-idle">{t("meetings.view.nowEmpty")}</p>;
  return (
    <section className="meetings-live" aria-label={t("meetings.view.now")}>
      {live.map((meeting) => (
        <Live key={meeting.id} meeting={meeting} time={time} caption={captions.find((c) => c.id === meeting.id)} />
      ))}
    </section>
  );
}

function Live({ meeting, time, caption }: { meeting: CurrentMeeting; time: number; caption?: Caption }) {
  const { t } = useTranslation();
  const { stage } = meeting;
  const app = t(`meetings.apps.${meeting.app}`);
  return (
    <article className="meetings-card meetings-recorder">
      <div className="meetings-recorder-head">
        {stage.kind === "recording" ? (
          <p className="meetings-stopwatch" role="timer" aria-label={t("meetings.view.recording")}>
            <span className="meeting-dot" aria-hidden />
            {stage.started_at_ms > 0 ? clock(time - stage.started_at_ms) : "0:00"}
          </p>
        ) : (
          <p className="meetings-question">{t("meetings.question.record")}</p>
        )}
        <div className="meetings-actions">
          {stage.kind === "asking" ? (
            <>
              <button className="meetings-button primary" onClick={() => answerMeetingPrompt(meeting.id, "record")}>
                {t("meetings.answer.record")}
              </button>
              <button className="meetings-button" onClick={() => answerMeetingPrompt(meeting.id, "not_now")}>
                {t("meetings.answer.not_now")}
              </button>
            </>
          ) : (
            <button className="meetings-button danger" onClick={() => stopMeeting(meeting.id).catch(() => {})}>
              {t("meetings.stop")}
            </button>
          )}
        </div>
      </div>
      <p className="meetings-title">{meeting.title || app}</p>
      <p className="meetings-data">
        {app}
        {stage.kind === "recording" && ` · ${t("meetings.channels")}`}
      </p>
      {caption && (caption.lines.length > 0 || caption.partial) && (
        <div className="meetings-captions" aria-live="polite" aria-label={t("meetings.captions.title")}>
          {caption.lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
          {caption.partial && <p className="partial">{caption.partial}</p>}
        </div>
      )}
    </article>
  );
}
