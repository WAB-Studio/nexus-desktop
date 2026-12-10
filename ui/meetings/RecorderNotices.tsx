import { useState } from "react";
import { useTranslation } from "react-i18next";
import { changeMeetingMic, changeMeetingOthers, type CurrentMeeting } from "../api/meetings";

type Recording = Extract<CurrentMeeting["stage"], { kind: "recording" }>;

/** As Meeting Transcriber's SilentProgram: a followed program that gave nothing at all for this long is likely the wrong one. */
const SILENT_MS = 10_000;
/** How long "Microphone back" stays. */
const BACK_SHOWN_MS = 5_000;
/** How long "Now recording X instead of Y" stays. */
const MOVED_SHOWN_MS = 30_000;

/** `HH:MM`, local time. */
const hour = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * What the recorder tells while a meeting records, as Meeting Transcriber does: a channel that stopped on its own
 * (unplugged, refused) and that the other one goes on; the followed program gone, or silent from the start; with
 * the ways out: another program, all audio, or the microphone tried again. And when Windows moved the default output
 * or microphone, what it records now.
 */
export function RecorderNotices(props: { id: string; stage: Recording; time: number; onChange?: () => void }) {
  const { t } = useTranslation();
  const { id, stage, time } = props;
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ key: string; at: number } | null>(null);
  const others = stage.others.kind === "program" ? stage.others.name : t("meetings.recorder.allAudio");
  const mic = stage.mic?.name || t("meetings.recorder.defaultOnly");

  const run = (call: Promise<void>, done: string, failed: string) => {
    setBusy(true);
    call.then(
      () => {
        setBusy(false);
        setSaid({ key: done, at: Date.now() });
      },
      () => {
        setBusy(false);
        setSaid({ key: failed, at: Date.now() });
      },
    );
  };

  const { others_now: heard, mic_now: mine } = stage;
  const program = stage.others.kind === "program";
  const silent =
    program && !stage.paused && heard.since_ms !== null && !heard.heard && time - heard.since_ms >= SILENT_MS;
  const stuck = heard.stopped_at_ms !== null || stage.program_gone || silent;

  return (
    <div className="recorder-notices" aria-live="assertive">
      {heard.stopped_at_ms !== null && (
        <p className="meetings-status attention">
          {t("meetings.recorder.othersStopped", { name: others, time: hour(heard.stopped_at_ms) })}
        </p>
      )}
      {heard.stopped_at_ms === null && stage.program_gone && (
        <p className="meetings-status attention">{t("meetings.recorder.programGone", { name: others })}</p>
      )}
      {heard.stopped_at_ms === null && !stage.program_gone && silent && (
        <p className="meetings-status waiting">{t("meetings.recorder.programSilent", { name: others })}</p>
      )}
      {stuck && !stage.paused && (
        <div className="recorder-ways">
          {props.onChange && (
            <button className="meetings-text-button" disabled={busy} onClick={props.onChange}>
              {t("meetings.recorder.change")}
            </button>
          )}
          {program && (
            <button
              className="meetings-button"
              disabled={busy}
              onClick={() =>
                run(changeMeetingOthers(id, { kind: "all" }), "meetings.recorder.allNow", "meetings.recorder.allFailed")
              }
            >
              {t("meetings.recorder.recordAll")}
            </button>
          )}
        </div>
      )}
      {mine.stopped_at_ms !== null && (
        <>
          <p className="meetings-status attention">
            {t("meetings.recorder.micStopped", { name: mic, time: hour(mine.stopped_at_ms) })}
          </p>
          <div className="recorder-ways">
            <button
              className="meetings-button"
              disabled={busy}
              onClick={() => run(changeMeetingMic(id, stage.mic), "meetings.recorder.micBack", "meetings.recorder.micAgainFailed")}
            >
              {t("meetings.recorder.tryAgain")}
            </button>
          </div>
        </>
      )}
      {stage.moved && time - stage.moved.at_ms < MOVED_SHOWN_MS && (
        <p className="meetings-status working">
          {t("meetings.recorder.moved", { from: stage.moved.from, to: stage.moved.to })}
        </p>
      )}
      {said && time - said.at < BACK_SHOWN_MS && <p className="meetings-status working">{t(said.key)}</p>}
    </div>
  );
}
