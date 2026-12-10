import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  answerMeetingPrompt,
  meetingsHistory,
  meetingTranscript,
  type CurrentMeeting,
  type PastMeeting,
} from "../api/meetings";
import { navigate } from "../window/navigate";
import { useMeetingName } from "./live";

interface Props {
  /** Recordings cut short (RF-28), waiting for Keep or Discard. */
  interrupted: CurrentMeeting[];
  /** Changes when the history may have changed. */
  reload: string;
}

/** Past meetings, newest first, each opening its summary, decisions, tasks, note and transcript. */
export function PastMeetings({ interrupted, reload }: Props) {
  const { t, i18n } = useTranslation();
  const name = useMeetingName();
  const [past, setPast] = useState<PastMeeting[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    meetingsHistory().then(
      (list) => {
        setPast(list ?? []);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, [reload]);

  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  const empty = interrupted.length === 0 && past?.length === 0;
  return (
    <>
      <h2>{t("meetings.view.history")}</h2>
      {failed && <p className="view-message">{t("meetings.view.loadFailed")}</p>}
      {empty && !failed && <p className="view-message">{t("meetings.view.historyEmpty")}</p>}
      {!empty && (
        <ul className="rows" aria-label={t("meetings.view.history")}>
          {interrupted.map((meeting) => (
            <li key={meeting.id} className="row">
              <span className="row-title">
                {t("meetings.view.interrupted")} · {name(meeting)}
              </span>
              <span className="meetings-actions">
                {(["keep", "discard"] as const).map((answer) => (
                  <button
                    key={answer}
                    className={`meetings-button${answer === "keep" ? " primary" : ""}`}
                    onClick={() => answerMeetingPrompt(meeting.id, answer)}
                  >
                    {t(`meetings.answer.${answer}`)}
                  </button>
                ))}
              </span>
              {meeting.stage.kind === "interrupted" && (
                <span className="row-detail">{date.format(meeting.stage.started_at_ms)}</span>
              )}
            </li>
          ))}
          {past?.map((meeting) => (
            <li key={meeting.id} className="row">
              <Past meeting={meeting} date={date} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Past({ meeting, date }: { meeting: PastMeeting; date: Intl.DateTimeFormat }) {
  const { t } = useTranslation();
  // `undefined` while closed; `null` when there is no transcript on this PC.
  const [transcript, setTranscript] = useState<string | null | undefined>(undefined);
  const minutes = meeting.ended_at_ms && Math.ceil((meeting.ended_at_ms - meeting.started_at_ms) / 60_000);
  const { note } = meeting;

  const toggleTranscript = () => {
    if (transcript !== undefined) setTranscript(undefined);
    else meetingTranscript(meeting.id).then((text) => setTranscript(text ?? null), () => setTranscript(null));
  };

  return (
    <details className="meetings-wide meetings-past">
      <summary>
        <span className="row-title">{meeting.title || t(`meetings.apps.${meeting.app}`)}</span>
        <span className="row-detail">
          {date.format(meeting.started_at_ms)} · {t(`meetings.apps.${meeting.app}`)}
          {minutes ? ` · ${t("meetings.view.duration", { minutes })}` : ""}
          {meeting.server && ` · ${meeting.server}`}
        </span>
        {meeting.tags.length > 0 && (
          <span className="meetings-tags">
            {meeting.tags.map((tag) => (
              <span key={tag} className="meetings-tag">
                #{tag}
              </span>
            ))}
          </span>
        )}
      </summary>
      <p className="meetings-summary">{meeting.summary}</p>
      {meeting.decisions.length > 0 && (
        <>
          <h3>{t("meetings.note.decisions")}</h3>
          <ul>
            {meeting.decisions.map((decision, index) => (
              <li key={index}>
                {decision.what} — {decision.who}
                {decision.review && ` (${t("meetings.note.review")})`}
              </li>
            ))}
          </ul>
        </>
      )}
      {meeting.tasks.length > 0 && (
        <>
          <h3>{t("meetings.note.tasks")}</h3>
          <ul>
            {meeting.tasks.map((task, index) => (
              <li key={index}>
                {task.who}: {task.what}
                {task.when && ` (${task.when})`}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>{t("meetings.view.note")}</h3>
      <p className="row-detail">
        {note
          ? `${[note.folder, note.title].filter(Boolean).join("/")} · ${t(`window.status.${note.status}`)}`
          : t("meetings.view.noNote")}
      </p>
      <div className="meetings-actions">
        {note && (
          <button className="meetings-button" onClick={() => navigate("nodex")}>
            {t("meetings.view.openNodex")}
          </button>
        )}
        <button className="meetings-button" aria-expanded={transcript !== undefined} onClick={toggleTranscript}>
          {t(transcript === undefined ? "meetings.view.showTranscript" : "meetings.view.hideTranscript")}
        </button>
      </div>
      {transcript !== undefined && (
        <pre className="meetings-transcript">{transcript ?? t("meetings.view.noTranscript")}</pre>
      )}
    </details>
  );
}
