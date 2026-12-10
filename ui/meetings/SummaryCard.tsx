import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  showMeetingSummary,
  stopMeetingSummary,
  summariseMeetingAgain,
  type DeepgramTrouble,
  type PastMeeting,
  type Renoted,
  type Run,
} from "../api/meetings";
import { isStale } from "./Insights";
import { isoStamp } from "./live";
import { TranscribeAgain } from "./TranscribeAgain";
import "./Detail.css";

interface Props {
  meeting: PastMeeting;
  /** It has a transcript to summarise again. */
  transcribed: boolean;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  onChanged: () => void;
  /** A new transcript replaced the old one: read it again. */
  onTranscribed: () => void;
  /** Claude started or ended summarising it again: the deletes step aside meanwhile, as MT's (R6-24). */
  onSummarising: (on: boolean) => void;
}

/** How the meeting was processed, as Meeting Transcriber's card: who transcribed and summarised it, and which of
 * its summaries is shown. */
export function SummaryCard({ meeting, transcribed, run, onChanged, onTranscribed, onSummarising }: Props) {
  const { t } = useTranslation();
  const [renoted, setRenoted] = useState<Renoted | null>(null);
  const [summarising, setWorking] = useState(false);
  const setSummarising = (on: boolean) => {
    setWorking(on);
    onSummarising(on);
  };
  // A processed meeting with no transcript had it deleted, and its summary with it (R4-19).
  const by = (done: Run | null) =>
    done ? (
      <>
        {[done.provider, done.model].filter(Boolean).join(" ")} ·{" "}
        {/* Only whole values wrap in the narrow side column, never inside the date. */}
        <span className="meetings-stamp">{isoStamp(done.at_ms)}</span>
      </>
    ) : (
      t(meeting.transcribed ? "meetings.detail.notYet" : "meetings.detail.deletedWithTranscript")
    );
  // Why the last "Transcribe again" failed; it goes with the next action, another meeting or the audio (R4-03).
  const [trouble, setTrouble] = useState<DeepgramTrouble | null>(null);
  useEffect(() => setTrouble(null), [meeting.id, meeting.audio_removed]);
  // The note that waited for Nodex reached it: the line saying it waits goes (R5-25).
  useEffect(() => {
    if (!meeting.note_waiting) setRenoted((now) => (now === "waiting" ? null : now));
  }, [meeting.note_waiting]);
  const stale = isStale(meeting);
  const shown = meeting.summaries.find((summary) => summary.shown)?.run ?? "";
  const after = (call: () => Promise<Renoted>) =>
    run(async () => {
      setRenoted(null);
      setTrouble(null);
      setRenoted(await call());
    }, onChanged);
  // Stopped by the person: the run's "stopped" answer is no error to show (R5-26).
  const stopped = useRef(false);
  const again = () => {
    setSummarising(true);
    setTrouble(null);
    stopped.current = false;
    run(
      () =>
        summariseMeetingAgain(meeting.id)
          .then(setRenoted, (e) => {
            if (!stopped.current) throw e;
          })
          .finally(() => setSummarising(false)),
      onChanged,
    );
  };
  const stop = () => {
    stopped.current = true;
    stopMeetingSummary(meeting.id).catch(() => {});
  };

  return (
    <section className="meetings-card">
      <dl className="meetings-facts">
        <dt>{t("meetings.detail.transcribed")}</dt>
        <dd>{by(meeting.transcribed)}</dd>
        <dt>{t("meetings.detail.summarised")}</dt>
        <dd>{by(meeting.summarised)}</dd>
      </dl>
      {meeting.summaries.length > 1 && (
        <label className="meetings-field">
          <span className="meetings-label">{t("meetings.detail.summaries")}</span>
          <select
            className="meetings-select"
            value={shown}
            onChange={(event) => after(() => showMeetingSummary(meeting.id, event.target.value))}
          >
            {meeting.summaries.map((summary, index) => (
              <option key={summary.run} value={summary.run}>
                {`${isoStamp(summary.accepted_at_ms)} · ${summary.written_by}`}
                {index === 0 ? ` ${t("meetings.detail.latest")}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {meeting.refusal && (
        <p className="meetings-status attention" role="status">
          {t(meeting.refusal.last ? "meetings.detail.lastRefused" : "meetings.detail.refused", {
            why: t(`meetings.refused.${meeting.refusal.condition}`, { defaultValue: t("meetings.refused.other") }),
          })}
        </p>
      )}
      {meeting.mended.length > 0 && (
        <div className="meetings-data">
          <p>{t("meetings.detail.mended")}</p>
          <ul>
            {meeting.mended.map((mend) => (
              <li key={mend.condition}>
                {t(`meetings.mended.${mend.condition}`, { count: mend.count })}
              </li>
            ))}
          </ul>
        </div>
      )}
      {stale && (
        <p className="meetings-status attention" role="status">
          {t("meetings.detail.stale")}
        </p>
      )}
      {trouble && (
        <p className="meetings-status attention" role="alert">
          {/* Not the processing job's "todo": nothing retries a re-transcription by itself. */}
          {t(`meetings.deepgram.${trouble}.said`)} {t("meetings.detail.transcribeAgainLater")}
        </p>
      )}
      {summarising ? (
        // As Meeting Transcriber's card while Claude works: what runs, and Stop.
        <div className="meetings-working" role="status">
          <span className="meetings-spinner" aria-hidden />
          <span className="meetings-status working">{t("meetings.detail.summarising")}</span>
          <button className="meetings-button" onClick={stop}>
            {t("meetings.detail.stopSummary")}
          </button>
        </div>
      ) : (
        transcribed && (
          <button className={`meetings-button${stale ? " primary" : ""}`} onClick={again}>
            {t("meetings.detail.summariseAgain")}
          </button>
        )
      )}
      {!meeting.audio_removed && !summarising && (
        <TranscribeAgain
          id={meeting.id}
          run={run}
          onDone={(why) => {
            setTrouble(why);
            if (!why) onTranscribed();
          }}
        />
      )}
      {renoted && renoted !== "replaced" && (
        <p className="meetings-data" role="status">
          {t(`meetings.detail.renoted.${renoted}`)}
        </p>
      )}
    </section>
  );
}
