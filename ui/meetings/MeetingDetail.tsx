import back from "@fluentui/svg-icons/icons/chevron_left_20_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import editIcon from "@fluentui/svg-icons/icons/edit_20_regular.svg?raw";
import { useEffect, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import nodexLogo from "../assets/logos/nodex.svg";
import { navigate } from "../window/navigate";
import { LabelChips } from "./LabelChips";
import "./Summary.css";
import { errorCode, errorDetail } from "../api/errors";
import { renameMeeting, retryMeeting, type CurrentMeeting, type PastMeeting } from "../api/meetings";
import { openMeetingsSettings } from "./settingsLink";
import { ActionControls } from "./ActionControls";
import { Approval } from "./Approval";
import { DetailSide } from "./DetailSide";
import { FoundAt } from "./Found";
import { Insights, marks } from "./Insights";
import { titleOf, type Entry } from "./entries";
import { LabelsPicker } from "./LabelsPicker";
import { LiveRecording } from "./LiveRecording";
import { tone, troubleOf, useStatus, when } from "./MeetingList";
import { Player, useAudio } from "./Player";
import { NameVoice, Transcript, useTranscript, WithVoices } from "./Transcript";
import { WhoIsWho } from "./WhoIsWho";
import { WordReview } from "./WordReview";

interface Props {
  entry: Entry;
  /** Opened from a search hit said at this moment. */
  atMs?: number | null;
  scroller: RefObject<HTMLElement | null>;
  onBack: () => void;
  /** A label opened from its chip. */
  onTag: (tag: string) => void;
  onDeleted: () => void;
  /** Stopped under 5 s: discarded, not kept. */
  onDiscarded: () => void;
  /** Something of it changed on disk: read the history again. */
  onChanged: () => void;
}

/** One meeting, as Meeting Transcriber lays it out: the summary and what came of it on the left, its facts,
 * labels, participants and actions on the right, and its audio along the bottom. */
export default function MeetingDetail({ entry, atMs, scroller, onBack, onTag, onDeleted, onDiscarded, onChanged }: Props) {
  const { t } = useTranslation();
  const status = useStatus();
  const [error, setError] = useState<{ code: string; detail: string | null } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [labels, setLabels] = useState(false);
  // Who is who open (`""`), or open on the voice to name (R3-06).
  const [who, setWho] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reread, setReread] = useState(0);
  const lines = useTranscript(entry.id, reread);
  const audio = useAudio(entry.id, entry.kind === "past" && entry.meeting.audio_removed);
  // An error belongs to the meeting it happened on.
  useEffect(() => setError(null), [entry.id]);
  const run = (call: () => Promise<unknown>, then?: () => void) =>
    call().then(
      () => {
        setError(null);
        then?.();
      },
      (e) => {
        setError({ code: errorCode(e), detail: errorDetail(e) });
        // Read the list again: a meeting deleted meanwhile closes the detail with a notice.
        onChanged();
      },
    );
  const { meeting } = entry;
  const done = entry.kind === "past" ? entry.meeting : null;
  // No audio on this PC: times are shown, not offered to play (R3-08).
  const seek = audio.available === false ? undefined : audio.seek;

  if (reviewing && done)
    return (
      <WordReview
        meeting={done}
        onDone={(changed) => {
          setReviewing(false);
          if (changed) {
            setReread((n) => n + 1);
            onChanged();
          }
        }}
      />
    );
  if (who !== null && done && lines)
    return (
      <WhoIsWho
        meeting={done}
        lines={lines}
        audio={audio}
        focus={who}
        onDone={(saved) => {
          setWho(null);
          if (saved) onChanged();
        }}
      />
    );

  const title = titleOf(entry, t);
  return (
    <article
      className="meetings-detail"
      // RNF-16: Esc goes back to the list, unless a box, a question or the labels dialog has it.
      onKeyDown={(event) => {
        const target = event.target as HTMLElement;
        if (event.key !== "Escape" || event.defaultPrevented || labels || renaming !== null) return;
        if (target.closest("input, textarea, select, [role=group], dialog")) return;
        onBack();
      }}
    >
      <button className="meetings-back" aria-label={t("meetings.detail.back")} onClick={onBack}>
        <span aria-hidden dangerouslySetInnerHTML={{ __html: back }} />
        {t("meetings.name")}
      </button>
      <header className="meetings-detail-head">
        <div className="meetings-detail-title">
          {renaming === null ? (
            <h1>
              {title}
              {done && (
                <button
                  className="meetings-icon-button meetings-rename-button"
                  aria-label={t("meetings.detail.rename")}
                  title={t("meetings.detail.rename")}
                  onClick={() => setRenaming(title)}
                >
                  <span aria-hidden dangerouslySetInnerHTML={{ __html: editIcon }} />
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
          <p className="meetings-detail-meta">
            <span>{[when(entry), t(`meetings.apps.${meeting.app}`), status(entry)[0]].filter(Boolean).join(" · ")}</span>
            {done && (
              <LabelChips meeting={done} run={run} onTag={onTag} onLabels={() => setLabels(true)} onChanged={onChanged} />
            )}
          </p>
        </div>
        {done?.note && (
          <button className="meetings-button" onClick={() => navigate("nodex")}>
            <img className="meetings-note-logo" src={nodexLogo} alt="" />
            {t("meetings.detail.note")}
          </button>
        )}
      </header>
      {error && (
        <p className="meetings-status attention" role="alert">
          {/* A sentence from the code; the core's own words only as a tooltip, for a bug report (R4-01). */}
          <span title={error.detail ?? undefined}>
            {t(`meetings.errors.${error.code}`, { defaultValue: t("meetings.errors.failed") })}
          </span>
          <button className="meetings-chip-remove" aria-label={t("meetings.errors.dismiss")} onClick={() => setError(null)}>
            <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
          </button>
        </p>
      )}
      {done && atMs != null && <FoundAt atMs={atMs} onPlay={seek && (() => audio.play(atMs))} />}
      <NameVoice.Provider value={done && lines ? setWho : null}>
        <div className="meetings-columns">
          <div className="meetings-main">
            {done ? (
              <Processed
                meeting={done}
                lines={lines}
                scroller={scroller}
                onSeek={seek}
                nowMs={audio.playing ? audio.at : null}
                run={run}
                onChanged={onChanged}
                onCorrected={() => {
                  setReread((n) => n + 1);
                  onChanged();
                }}
              />
            ) : (
              <>
                <LiveRecording meeting={entry.meeting as CurrentMeeting} run={(call) => run(call)} onDiscarded={onDiscarded} />
                <State
                  meeting={entry.meeting as CurrentMeeting}
                  onRetry={() => run(() => retryMeeting(meeting.id))}
                  onDiscarded={onDiscarded}
                />
              </>
            )}
          </div>
          <DetailSide
            entry={entry}
            lines={lines}
            run={run}
            onWho={() => setWho("")}
            onCorrections={() => setReviewing(true)}
            onChanged={onChanged}
            onDeleted={onDeleted}
            onTranscriptDeleted={() => {
              setReread((n) => n + 1);
              onChanged();
            }}
          />
        </div>
      </NameVoice.Provider>
      {done && <Player audio={audio} length={done.duration_ms ?? 0} marks={marks(done)} />}
      {labels && done && (
        <LabelsPicker meeting={done} onChanged={onChanged} onClose={() => setLabels(false)} />
      )}
    </article>
  );
}

function Processed(props: {
  meeting: PastMeeting;
  lines: ReturnType<typeof useTranscript>;
  scroller: RefObject<HTMLElement | null>;
  onSeek?: (ms: number) => void;
  /** Where the audio plays now: its line is marked. */
  nowMs: number | null;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  onChanged: () => void;
  onCorrected: () => void;
}) {
  const { t } = useTranslation();
  const { meeting } = props;
  return (
    <>
      {(meeting.summary || meeting.decisions.length + meeting.actions.length + meeting.open_questions.length > 0) && (
        <article id="meeting-summary" className="meetings-summary" aria-labelledby="meeting-summary-title">
          <h2 id="meeting-summary-title">{t("meetings.detail.summary")}</h2>
          {meeting.summary && <p className="meetings-said">
              <WithVoices text={meeting.summary} names={meeting.voices} />
            </p>}
          <Insights
            meeting={meeting}
            lines={props.lines}
            onSeek={props.onSeek}
            action={(index) => (
              <ActionControls meeting={meeting} index={index} run={props.run} onChanged={props.onChanged} />
            )}
          />
        </article>
      )}
      <Transcript
        lines={props.lines}
        names={meeting.voices}
        scroller={props.scroller}
        onSeek={props.onSeek}
        nowMs={props.nowMs}
        correct={{ meeting, onCorrected: props.onCorrected }}
      />
    </>
  );
}

/** Processing, or waiting on something: what, and the one thing that moves it on. */
function State({
  meeting,
  onRetry,
  onDiscarded,
}: {
  meeting: CurrentMeeting;
  onRetry: () => void;
  onDiscarded: () => void;
}) {
  const { t } = useTranslation();
  if (meeting.stage.kind !== "processing") return null;
  const { step } = meeting.stage;
  const help = {
    deepgram_key: "meetings.detail.keyHelp",
    approval: null,
    paused: "meetings.detail.pausedHelp",
    unreachable: "meetings.detail.unreachableHelp",
    failed: "meetings.detail.failedHelp",
    server: "meetings.detail.serverHelp",
    transcribing: "meetings.detail.workingHelp",
    summarizing: "meetings.detail.workingHelp",
    queued: "meetings.detail.queuedHelp",
  }[step];
  const trouble = troubleOf(meeting.stage);
  return (
    <section className={`meetings-card ${tone(step) === "attention" ? "attention" : "calm"}`} role="status">
      <h2 className={`meetings-status ${tone(step)}`}>
        {t(meeting.stage.short && step === "approval" ? "meetings.step.short" : `meetings.step.${step}`)}
      </h2>
      {step === "failed" && meeting.stage.refused ? (
        <p className="meetings-said">
          {t("meetings.detail.refused", {
            why: t(`meetings.refused.${meeting.stage.refused}`, { defaultValue: t("meetings.refused.other") }),
          })}
        </p>
      ) : trouble ? (
        <>
          <p className="meetings-said">{t(`meetings.deepgram.${trouble}.said`)}</p>
          <p className="meetings-said">{t(`meetings.deepgram.${trouble}.todo`)}</p>
        </>
      ) : help ? (
        <p className="meetings-said">{t(help)}</p>
      ) : (
        <Approval
          id={meeting.id}
          short={meeting.stage.short ? { durationMs: meeting.stage.duration_ms, onDiscarded } : undefined}
        />
      )}
      {(step === "deepgram_key" || trouble === "refused" || trouble === "no_key") && (
        <button className="meetings-button primary" onClick={() => openMeetingsSettings("deepgram")}>
          {t("meetings.detail.openConnections")}
        </button>
      )}
      {(step === "failed" || step === "paused" || step === "unreachable") && (
        <button className="meetings-button primary" onClick={onRetry}>
          {t("meetings.detail.retry")}
        </button>
      )}
    </section>
  );
}
