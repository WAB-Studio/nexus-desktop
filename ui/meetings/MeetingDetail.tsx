import back from "@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { deleteMeeting, retryMeeting, type CurrentMeeting, type PastMeeting } from "../api/meetings";
import { errorCode } from "../api/errors";
import { openSettingsAt } from "../settings/Settings";
import { Discard } from "../window/Discard";
import { navigate } from "../window/navigate";
import type { Entry } from "./entries";
import { tone, useFacts } from "./MeetingList";
import { Transcript } from "./Transcript";

interface Props {
  entry: Entry;
  scroller: RefObject<HTMLElement | null>;
  onBack: () => void;
  onDeleted: () => void;
}

/** One meeting, as Meeting Transcriber lays it out: what was said on the left, its state and note on the right. */
export default function MeetingDetail({ entry, scroller, onBack, onDeleted }: Props) {
  const { t } = useTranslation();
  const facts = useFacts();
  const [error, setError] = useState<string | null>(null);
  const run = (call: () => Promise<unknown>, then?: () => void) =>
    call().then(
      () => {
        setError(null);
        then?.();
      },
      (e) => setError(errorCode(e)),
    );
  const { meeting } = entry;

  return (
    <article className="meetings-detail">
      <header className="meetings-detail-head">
        <button className="meetings-icon-button" aria-label={t("meetings.detail.back")} onClick={onBack}>
          <span aria-hidden dangerouslySetInnerHTML={{ __html: back }} />
        </button>
        <div>
          <h1>{meeting.title || t(`meetings.apps.${meeting.app}`)}</h1>
          <p className="meetings-data">{facts(entry)}</p>
        </div>
      </header>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
      <div className="meetings-columns">
        <div className="meetings-main">
          {entry.kind === "past" ? (
            <Processed meeting={entry.meeting} scroller={scroller} />
          ) : (
            <State meeting={entry.meeting} onRetry={() => run(() => retryMeeting(meeting.id))} />
          )}
        </div>
        <aside className="meetings-side">
          {entry.kind === "past" && <Note meeting={entry.meeting} />}
          {deletable(entry) && (
            <section className="meetings-card">
              <Discard
                label={t(entry.kind === "past" ? "meetings.detail.delete" : "meetings.detail.discard")}
                ask={t(entry.kind === "past" ? "meetings.detail.deleteAsk" : "meetings.detail.discardAsk")}
                yes={t(entry.kind === "past" ? "meetings.detail.deleteYes" : "meetings.detail.discardYes")}
                onYes={() => run(() => deleteMeeting(meeting.id), onDeleted)}
              />
            </section>
          )}
        </aside>
      </div>
    </article>
  );
}

/** Not while Deepgram or Claude work on it: the core refuses that too. */
const deletable = (entry: Entry) =>
  entry.kind === "past" ||
  (entry.meeting.stage.kind === "processing" && ["deepgram_key", "failed", "server"].includes(entry.meeting.stage.step));

function Processed({ meeting, scroller }: { meeting: PastMeeting; scroller: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation();
  return (
    <>
      {meeting.summary && (
        <section className="meetings-card calm">
          <h2>{t("meetings.detail.summary")}</h2>
          <p className="meetings-said">{meeting.summary}</p>
        </section>
      )}
      {meeting.decisions.length > 0 && (
        <section className="meetings-card">
          <h2>
            {t("meetings.note.decisions")} <span className="meetings-count">{meeting.decisions.length}</span>
          </h2>
          <ul className="meetings-items">
            {meeting.decisions.map((decision, index) => (
              <li key={index}>
                <span className="meetings-said">{decision.what}</span>
                <span className="meetings-data">
                  {decision.who}
                  {decision.review && <span className="meetings-doubt">{t("meetings.note.review")}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {meeting.tasks.length > 0 && (
        <section className="meetings-card">
          <h2>
            {t("meetings.note.tasks")} <span className="meetings-count">{meeting.tasks.length}</span>
          </h2>
          <ul className="meetings-items">
            {meeting.tasks.map((task, index) => (
              <li key={index}>
                <span className="meetings-said">{task.what}</span>
                <span className="meetings-data">
                  {task.who}
                  {task.when && ` · ${t("meetings.detail.by", { when: task.when })}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Transcript id={meeting.id} scroller={scroller} />
    </>
  );
}

/** Processing, or waiting on something: what, and the one thing that moves it on. */
function State({ meeting, onRetry }: { meeting: CurrentMeeting; onRetry: () => void }) {
  const { t } = useTranslation();
  if (meeting.stage.kind !== "processing") return null;
  const { step } = meeting.stage;
  const help = {
    deepgram_key: "meetings.detail.keyHelp",
    failed: "meetings.detail.failedHelp",
    server: "meetings.detail.serverHelp",
    transcribing: "meetings.detail.workingHelp",
    summarizing: "meetings.detail.workingHelp",
  }[step];
  return (
    <section className={`meetings-card ${tone(step) === "attention" ? "attention" : "calm"}`} role="status">
      <h2 className={`meetings-status ${tone(step)}`}>{t(`meetings.step.${step}`)}</h2>
      <p className="meetings-said">{t(help)}</p>
      {step === "deepgram_key" && (
        <button className="meetings-button primary" onClick={() => openSettingsAt("connections")}>
          {t("meetings.detail.openConnections")}
        </button>
      )}
      {step === "failed" && (
        <button className="meetings-button primary" onClick={onRetry}>
          {t("meetings.detail.retry")}
        </button>
      )}
    </section>
  );
}

function Note({ meeting }: { meeting: PastMeeting }) {
  const { t } = useTranslation();
  const { note } = meeting;
  return (
    <>
      <section className="meetings-card">
        <h2 className="meetings-label">{t("meetings.detail.status")}</h2>
        <p className="meetings-status working">{t("meetings.detail.processed")}</p>
      </section>
      <section className="meetings-card">
        <h2 className="meetings-label">{t("meetings.detail.note")}</h2>
        {note ? (
          <>
            <p className="meetings-said">{[note.folder, note.title].filter(Boolean).join("/")}</p>
            <p className="meetings-data">{t(`window.status.${note.status}`)}</p>
            <button className="meetings-button" onClick={() => navigate("nodex")}>
              {t("meetings.detail.openNodex")}
            </button>
          </>
        ) : (
          <p className="meetings-data">{t("meetings.detail.noNote")}</p>
        )}
      </section>
      {meeting.tags.length > 0 && (
        <section className="meetings-card">
          <h2 className="meetings-label">{t("meetings.note.tags")}</h2>
          <p className="meetings-row-tags">{meeting.tags.map((tag) => `#${tag}`).join("  ")}</p>
        </section>
      )}
    </>
  );
}
