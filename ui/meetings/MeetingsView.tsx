import { useTranslation } from "react-i18next";
import { answerMeetingPrompt, stopMeeting, type Caption, type CurrentMeeting } from "../api/meetings";
import { navigate } from "../window/navigate";
import "./dot.css";
import { clock, isRecording, useCaptions, useClock, useMeetingName, useNow } from "./live";
import "./MeetingsView.css";
import { PastMeetings } from "./PastMeetings";

/** The Meetings view (RF-27 to RF-32): calls now, what is being processed, and past meetings. */
export function MeetingsView() {
  const { t } = useTranslation();
  const now = useNow();
  const captions = useCaptions();
  const time = useClock(now.some(isRecording));
  const live = now.filter((m) => m.stage.kind === "asking" || m.stage.kind === "recording");
  const processing = now.filter((m) => m.stage.kind === "processing");
  const interrupted = now.filter((m) => m.stage.kind === "interrupted");

  return (
    <section className="view meetings">
      <h1>{t("meetings.name")}</h1>
      <h2>{t("meetings.view.now")}</h2>
      {live.length === 0 ? (
        <p className="view-message">{t("meetings.view.nowEmpty")}</p>
      ) : (
        <ul className="rows" aria-label={t("meetings.view.now")}>
          {live.map((meeting) => (
            <li key={meeting.id} className="row">
              <Live meeting={meeting} time={time} caption={captions.find((c) => c.id === meeting.id)} />
            </li>
          ))}
        </ul>
      )}
      {processing.length > 0 && (
        <>
          <h2>{t("meetings.view.processing")}</h2>
          <ul className="rows" aria-label={t("meetings.view.processing")}>
            {processing.map((meeting) => (
              <li key={meeting.id} className="row">
                <Processing meeting={meeting} />
              </li>
            ))}
          </ul>
        </>
      )}
      {/* History reloads whenever a meeting leaves processing. */}
      <PastMeetings interrupted={interrupted} reload={processing.map((m) => m.id).join()} />
    </section>
  );
}

function Live({ meeting, time, caption }: { meeting: CurrentMeeting; time: number; caption?: Caption }) {
  const { t } = useTranslation();
  const name = useMeetingName();
  const { stage } = meeting;
  return (
    <>
      <span className="row-title">{name(meeting)}</span>
      <span className="meetings-actions">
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
          <button className="meetings-button" onClick={() => stopMeeting(meeting.id).catch(() => {})}>
            {t("meetings.stop")}
          </button>
        )}
      </span>
      <span className="row-detail meetings-state">
        {stage.kind === "recording" ? (
          <>
            <span className="meeting-dot" aria-hidden />
            {t("meetings.view.recording")}
            {stage.started_at_ms > 0 && ` · ${clock(time - stage.started_at_ms)}`} · {t("meetings.channels")}
          </>
        ) : (
          t("meetings.view.asking")
        )}
      </span>
      {caption && (caption.lines.length > 0 || caption.partial) && (
        <div className="meetings-wide meetings-captions" aria-live="polite" aria-label={t("meetings.captions.title")}>
          {caption.lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
          {caption.partial && <p className="row-detail">{caption.partial}</p>}
        </div>
      )}
    </>
  );
}

function Processing({ meeting }: { meeting: CurrentMeeting }) {
  const { t } = useTranslation();
  const name = useMeetingName();
  const step = meeting.stage.kind === "processing" ? meeting.stage.step : null;
  return (
    <>
      <span className="row-title">{name(meeting)}</span>
      <span className="meetings-actions">
        {step === "deepgram_key" && (
          <button className="meetings-button" onClick={() => navigate("settings")}>
            {t("meetings.view.openConnections")}
          </button>
        )}
      </span>
      <span className="row-detail" role="status">
        {t(`meetings.step.${step}`)}
      </span>
    </>
  );
}
