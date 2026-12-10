import back from "@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { renameMeeting, retryMeeting, type CurrentMeeting, type PastMeeting } from "../api/meetings";
import { openSettingsAt } from "../settings/Settings";
import { Approval } from "./Approval";
import { DetailSide } from "./DetailSide";
import { FoundAt } from "./Found";
import type { Entry } from "./entries";
import { LabelsPicker } from "./LabelsPicker";
import { tone, useStatus, when } from "./MeetingList";
import { Player, useAudio } from "./Player";
import { Transcript, useSpeaker, useTranscript } from "./Transcript";
import { WhoIsWho } from "./WhoIsWho";

interface Props {
  entry: Entry;
  /** Opened from a search hit said at this moment. */
  atMs?: number | null;
  /** Every processed meeting, for the label tree and the names already used. */
  past: PastMeeting[];
  scroller: RefObject<HTMLElement | null>;
  onBack: () => void;
  onDeleted: () => void;
  /** Something of it changed on disk: read the history again. */
  onChanged: () => void;
}

/** One meeting, as Meeting Transcriber lays it out: the summary and what came of it on the left, its facts,
 * labels, participants and actions on the right, and its audio along the bottom. */
export default function MeetingDetail({ entry, atMs, past, scroller, onBack, onDeleted, onChanged }: Props) {
  const { t } = useTranslation();
  const status = useStatus();
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [labels, setLabels] = useState(false);
  const [who, setWho] = useState(false);
  const [reread, setReread] = useState(0);
  const lines = useTranscript(entry.id, reread);
  const audio = useAudio(entry.id);
  const run = (call: () => Promise<unknown>, then?: () => void) =>
    call().then(
      () => {
        setError(null);
        then?.();
      },
      (e) => setError(errorCode(e)),
    );
  const { meeting } = entry;
  const done = entry.kind === "past" ? entry.meeting : null;

  if (who && done && lines)
    return (
      <WhoIsWho
        meeting={done}
        lines={lines}
        past={past}
        audio={audio}
        onDone={(saved) => {
          setWho(false);
          if (saved) onChanged();
        }}
      />
    );

  const title = meeting.title || t(`meetings.apps.${meeting.app}`);
  return (
    <article className="meetings-detail">
      <header className="meetings-detail-head">
        <button className="meetings-icon-button" aria-label={t("meetings.detail.back")} onClick={onBack}>
          <span aria-hidden dangerouslySetInnerHTML={{ __html: back }} />
        </button>
        <div>
          {renaming === null ? (
            <h1>
              {title}
              {done && (
                <button className="meetings-text-button" onClick={() => setRenaming(title)}>
                  {t("meetings.detail.rename")}
                </button>
              )}
            </h1>
          ) : (
            <form
              className="meetings-rename"
              onSubmit={(event) => {
                event.preventDefault();
                run(() => renameMeeting(meeting.id, renaming), () => {
                  setRenaming(null);
                  onChanged();
                });
              }}
            >
              <input
                className="meetings-select"
                aria-label={t("meetings.detail.rename")}
                autoFocus
                value={renaming}
                onChange={(event) => setRenaming(event.target.value)}
              />
              <button className="meetings-button primary">{t("meetings.detail.renameSave")}</button>
              <button type="button" className="meetings-text-button" onClick={() => setRenaming(null)}>
                {t("meetings.detail.renameCancel")}
              </button>
            </form>
          )}
          <p className="meetings-data">{[when(entry), status(entry)[0]].filter(Boolean).join(" · ")}</p>
        </div>
      </header>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
      {done && atMs != null && <FoundAt atMs={atMs} onPlay={() => audio.play(atMs)} />}
      <div className="meetings-columns">
        <div className="meetings-main">
          {done ? (
            <Processed meeting={done} lines={lines} scroller={scroller} />
          ) : (
            <State meeting={entry.meeting as CurrentMeeting} onRetry={() => run(() => retryMeeting(meeting.id))} />
          )}
        </div>
        <DetailSide
          entry={entry}
          lines={lines}
          run={run}
          onLabels={() => setLabels(true)}
          onWho={() => setWho(true)}
          onChanged={onChanged}
          onDeleted={onDeleted}
          onTranscriptDeleted={() => setReread((n) => n + 1)}
        />
      </div>
      {done && <Player audio={audio} length={done.duration_ms ?? 0} />}
      {labels && done && (
        <LabelsPicker meeting={done} past={past} onChanged={onChanged} onClose={() => setLabels(false)} />
      )}
    </article>
  );
}

function Processed(props: {
  meeting: PastMeeting;
  lines: ReturnType<typeof useTranscript>;
  scroller: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const { meeting } = props;
  const speaker = useSpeaker(meeting.voices);
  return (
    <>
      {meeting.summary && (
        <section className="meetings-card meetings-summary">
          <p className="meetings-said">{meeting.summary}</p>
        </section>
      )}
      {meeting.decisions.length > 0 && (
        <section className="meetings-card">
          <h2>
            {t("meetings.detail.decided")} <span className="meetings-count">{meeting.decisions.length}</span>
          </h2>
          <ul className="meetings-items">
            {meeting.decisions.map((decision, index) => (
              <li key={index}>
                <span className="meetings-said">{decision.statement}</span>
                <span className="meetings-data">{speaker(decision.evidence.speaker_label)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {meeting.actions.length > 0 && (
        <section className="meetings-card">
          <h2>
            {t("meetings.detail.pending")} <span className="meetings-count">{meeting.actions.length}</span>
          </h2>
          <ul className="meetings-items">
            {meeting.actions.map((action, index) => (
              <li key={index}>
                <span className="meetings-said">{action.statement}</span>
                <span className="meetings-data">
                  {speaker(action.evidence.speaker_label)}
                  {action.due_date && ` · ${t("meetings.detail.by", { when: action.due_date })}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {meeting.open_questions.length > 0 && (
        <section className="meetings-card">
          <h2>
            {t("meetings.detail.questions")} <span className="meetings-count">{meeting.open_questions.length}</span>
          </h2>
          <ul className="meetings-items">
            {meeting.open_questions.map((question, index) => (
              <li key={index}>
                <span className="meetings-said">{question.question}</span>
                <span className="meetings-data">{speaker(question.evidence.speaker_label)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Transcript lines={props.lines} names={meeting.voices} scroller={props.scroller} />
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
    approval: null,
    failed: "meetings.detail.failedHelp",
    server: "meetings.detail.serverHelp",
    transcribing: "meetings.detail.workingHelp",
    summarizing: "meetings.detail.workingHelp",
  }[step];
  return (
    <section className={`meetings-card ${tone(step) === "attention" ? "attention" : "calm"}`} role="status">
      <h2 className={`meetings-status ${tone(step)}`}>{t(`meetings.step.${step}`)}</h2>
      {help ? <p className="meetings-said">{t(help)}</p> : <Approval id={meeting.id} />}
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
