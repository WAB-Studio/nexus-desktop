import { useTranslation } from "react-i18next";
import { answerMeetingPrompt, pauseMeeting, stopMeeting, type CurrentMeeting } from "../api/meetings";
import { CaptionText } from "./CaptionText";
import "./dot.css";
import { clock, elapsed, stamp, useCaptions, useClock } from "./live";
import { useLevels } from "./meter";
import { Channel } from "./Recorder";
import "./Recorder.css";
import { RecorderNotices } from "./RecorderNotices";

type Stage = CurrentMeeting["stage"];
type Recording = Extract<Stage, { kind: "recording" }>;
/** Runs a command; a failure shows in the detail. */
type Run = (call: () => Promise<unknown>) => void;

/**
 * A meeting's page while it records (RF-28, RF-30): how long it has recorded, both channels' meters, its
 * microphone, its live captions and what went wrong with a channel; or, cut short, keep or discard it.
 */
export function LiveRecording(props: { meeting: CurrentMeeting; run: Run; onDiscarded: () => void }) {
  const { meeting, run } = props;
  const { stage } = meeting;
  if (stage.kind === "recording")
    return <Live id={meeting.id} stage={stage} run={run} onDiscarded={props.onDiscarded} />;
  if (stage.kind === "interrupted") return <Interrupted id={meeting.id} startedAt={stage.started_at_ms} run={run} />;
  return null;
}

function Live({ id, stage, run, onDiscarded }: { id: string; stage: Recording; run: Run; onDiscarded: () => void }) {
  const { t } = useTranslation();
  const time = useClock(true);
  const readings = useLevels(id, stage.others, stage.mic);
  const caption = useCaptions().find((c) => c.id === id);
  const others = stage.others.kind === "program" ? stage.others.name : t("meetings.recorder.allAudio");

  return (
    <>
      <section className="meetings-card recorder" aria-label={t("meetings.live.title")}>
        <header className="recorder-head">
          <p className="meetings-status working" role="timer">
            <span className="meeting-dot" aria-hidden />{" "}
            {t(stage.paused ? "meetings.recorder.paused" : "meetings.recorder.recording", {
              time: clock(elapsed(stage, time)),
            })}
          </p>
          <div className="recorder-tools">
            <button className="meetings-button" onClick={() => run(() => pauseMeeting(id, !stage.paused))}>
              {t(stage.paused ? "meetings.recorder.resume" : "meetings.recorder.pause")}
            </button>
            <button className="meetings-button primary" onClick={() => run(() => stopMeeting(id).then((kept) => kept || onDiscarded()))}>
              {t("meetings.recorder.stop")}
            </button>
          </div>
        </header>
        <div className="recorder-channels">
          <Channel name={`${t("meetings.recorder.others")} · ${others}`} reading={readings.app} meter={t("meetings.recorder.meterOthers")} />
          <span className="recorder-divider" aria-hidden />
          <Channel name={t("meetings.recorder.me")} reading={readings.mic} meter={t("meetings.recorder.meterMe")} />
        </div>
        <MicIndicator stage={stage} />
        <RecorderNotices id={id} stage={stage} time={time} />
      </section>
      <section className="meetings-card meetings-captions" aria-live="polite" aria-label={t("meetings.captions.title")}>
        <h2>{t("meetings.captions.title")}</h2>
        <CaptionText caption={caption} />
      </section>
    </>
  );
}

/** Whether this meeting gets the microphone, which one, and whether another recording shares it (RF-29). */
function MicIndicator({ stage }: { stage: Recording }) {
  const { t } = useTranslation();
  const { mic, mic_now: now } = stage;
  const name = mic?.name || t("meetings.recorder.defaultOnly");
  const [text, tone] = !mic
    ? [t("meetings.live.noMic"), "waiting"]
    : now.stopped_at_ms !== null
      ? [t("meetings.live.micStopped", { name }), "attention"]
      : stage.shares_mic
        ? [t("meetings.live.micShared", { name }), "working"]
        : [t("meetings.live.mic", { name }), "working"];
  return <p className={`meetings-status ${tone}`}>{text}</p>;
}

/** Cut short (the PC shut down mid-recording): nothing recorded is lost until it is kept or discarded. */
function Interrupted({ id, startedAt, run }: { id: string; startedAt: number; run: Run }) {
  const { t } = useTranslation();
  return (
    <section className="meetings-card attention" role="status">
      <h2 className="meetings-status attention">{t("meetings.live.cut")}</h2>
      <p className="meetings-said">{t("meetings.live.cutHelp", { when: stamp(startedAt) })}</p>
      <div className="recorder-ways">
        <button className="meetings-button" onClick={() => run(() => answerMeetingPrompt(id, "discard"))}>
          {t("meetings.answer.discard")}
        </button>
        <button className="meetings-button primary" onClick={() => run(() => answerMeetingPrompt(id, "keep"))}>
          {t("meetings.answer.keep")}
        </button>
      </div>
    </section>
  );
}
