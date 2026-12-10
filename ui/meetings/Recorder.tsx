import pauseIcon from "@fluentui/svg-icons/icons/pause_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/stop_20_regular.svg?raw";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  answerMeetingPrompt,
  changeMeetingMic,
  changeMeetingOthers,
  meetingRecordingDefaults,
  pauseMeeting,
  startMeeting,
  stopMeeting,
  type CurrentMeeting,
  type RecordingDefaults,
} from "../api/meetings";
import { meetingsSettings, setMeetingsSettings, type MeetingsPrefs } from "../api/meetingsSettings";
import { CaptionText } from "./CaptionText";
import { ALL, DEFAULT_MIC, micOf, micValue, NO_MIC, othersOf, othersValue, rememberedMic, rememberedOthers } from "./choice";
import "./dot.css";
import "./Recorder.css";
import { LevelMeter, SILENCE } from "./LevelMeter";
import { clock, elapsed, useCaptions, useClock } from "./live";
import { useDevices, useLevels, type Reading } from "./meter";
import { RecorderNotices } from "./RecorderNotices";

const LANGUAGES = ["multi", "es", "en"] as const;

/**
 * "Record a meeting", as Meeting Transcriber's main window (RF-27, RF-28, RF-30): what to record from the
 * others (one program or all audio) and from me (a microphone or none), each with its live level and peak, and
 * Start. The choices start as remembered from the last meeting. Recording only ever starts from that click.
 */
export function Recorder({ now }: { now: CurrentMeeting[] }) {
  const { t } = useTranslation();
  const { sources, mics, reload } = useDevices();
  const [defaults, setDefaults] = useState<RecordingDefaults | null>(null);
  const [othersChoice, setOthers] = useState<string | null>(null);
  const [micChoice, setMic] = useState<string | null>(null);
  // Deepgram's language is Settings › Meetings' one; this picker reads and writes it.
  const [prefs, setPrefs] = useState<MeetingsPrefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [switching, setSwitching] = useState(false);
  const othersSelect = useRef<HTMLSelectElement>(null);
  const [notice, setNotice] = useState<{ key: string; name?: string } | null>(null);
  useEffect(() => {
    meetingRecordingDefaults().then(setDefaults, () => {});
    meetingsSettings().then((view) => setPrefs(view.settings), () => {});
  }, []);

  const recording = now.find((m) => m.stage.kind === "recording");
  const stage = recording?.stage.kind === "recording" ? recording.stage : null;
  // While recording, the pickers show what the recording hears.
  const othersPicked = stage ? othersValue(stage.others) : (othersChoice ?? rememberedOthers(defaults, sources));
  const others = stage ? stage.others : othersOf(othersPicked, sources);
  const mic = stage ? stage.mic : micOf(micChoice ?? rememberedMic(defaults), mics);
  const language = prefs?.language ?? "multi";
  const readings = useLevels(recording?.id ?? null, others, mic);
  const time = useClock(Boolean(stage));
  const recorded = stage?.others.kind === "program" ? stage.others : null;
  const asking = now.filter((m) => m.stage.kind === "asking");

  // While recording, a choice changes what the recording hears (as Meeting Transcriber's card does).
  const change = (call: Promise<void>, failure: { key: string; name?: string }) => {
    setSwitching(true);
    setNotice(null);
    call.then(
      () => setSwitching(false),
      () => {
        setSwitching(false);
        setNotice(failure);
      },
    );
  };
  const pickOthers = (value: string) => {
    if (!recording) return setOthers(value);
    const next = othersOf(value, sources);
    if (!next) return;
    const failure =
      next.kind === "all"
        ? { key: "meetings.recorder.allFailed" }
        : { key: "meetings.recorder.programFailed", name: next.name };
    change(changeMeetingOthers(recording.id, next), failure);
  };
  const pickMic = (value: string) => {
    if (!recording) return setMic(value);
    change(changeMeetingMic(recording.id, micOf(value, mics)), { key: "meetings.recorder.micFailed" });
  };

  const failedAction = () => setNotice({ key: "meetings.errors.failed" });
  const pickLanguage = (value: string) => {
    if (!prefs) return;
    const next = { ...prefs, language: value === "multi" ? null : value };
    setPrefs(next);
    setMeetingsSettings(next).catch(() => setFailed(true));
  };

  const start = () => {
    if (!others) return;
    setFailed(false);
    setNotice(null);
    startMeeting(others, mic).then(
      () => meetingRecordingDefaults().then(setDefaults, () => {}),
      () => setFailed(true),
    );
  };

  return (
    <section className="meetings-card recorder" aria-labelledby="recorder-title">
      <header className="recorder-head">
        <h1 id="recorder-title">{t("meetings.recorder.title")}</h1>
        <div className="recorder-tools">
          <select
            className="meetings-select"
            aria-label={t("meetings.recorder.language")}
            value={language}
            disabled={Boolean(stage) || !prefs}
            onChange={(event) => pickLanguage(event.target.value)}
          >
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {t(`meetings.recorder.languages.${code}`)}
              </option>
            ))}
          </select>
          <span className="recorder-model" title={t("meetings.recorder.modelLabel")}>
            {t("meetings.recorder.model")}
          </span>
        </div>
      </header>

      <div className="recorder-channels">
        <Channel name={t("meetings.recorder.others")} reading={readings.app} paused={stage?.paused} meter={t("meetings.recorder.meterOthers")}>
          <select
            ref={othersSelect}
            className="meetings-select"
            aria-label={t("meetings.recorder.others")}
            value={othersPicked}
            disabled={switching}
            onMouseDown={reload}
            onChange={(event) => pickOthers(event.target.value)}
          >
            <option value={ALL}>{t("meetings.recorder.allAudio")}</option>
            {recorded && !sources.some((s) => s.process_id === recorded.process_id) && (
              <option value={othersPicked}>{recorded.title || recorded.name}</option>
            )}
            {sources.map((s) => (
              <option key={`${s.process_id}|${s.title}`} value={s.process_id}>
                {s.title}
              </option>
            ))}
          </select>
        </Channel>
        <Channel name={t("meetings.recorder.me")} reading={readings.mic} paused={stage?.paused} meter={t("meetings.recorder.meterMe")}>
          <select
            className="meetings-select"
            aria-label={t("meetings.recorder.me")}
            value={micValue(mic)}
            disabled={switching}
            onMouseDown={reload}
            onChange={(event) => pickMic(event.target.value)}
          >
            <option value={NO_MIC}>{t("meetings.recorder.noMic")}</option>
            {!mics.some((m) => m.default) && <option value={DEFAULT_MIC}>{t("meetings.recorder.defaultOnly")}</option>}
            {mics.map((m) => (
              <option key={m.id} value={m.default ? DEFAULT_MIC : m.id}>
                {m.default ? t("meetings.recorder.defaultMic", { name: m.name }) : m.name}
              </option>
            ))}
          </select>
        </Channel>
      </div>

      {asking.map((meeting) => (
        <div key={meeting.id} className="recorder-ask">
          <span>
            {t("meetings.question.record")} <span className="meetings-data">{t(`meetings.apps.${meeting.app}`)}</span>
          </span>
          <button className="meetings-button" onClick={() => answerMeetingPrompt(meeting.id, "not_now").catch(failedAction)}>
            {t("meetings.answer.not_now")}
          </button>
          <button className="meetings-button primary" onClick={() => answerMeetingPrompt(meeting.id, "record").catch(failedAction)}>
            {t("meetings.answer.record")}
          </button>
        </div>
      ))}
      {recording && <Captions id={recording.id} />}
      {recording && stage && (
        <RecorderNotices id={recording.id} stage={stage} time={time} onChange={() => othersSelect.current?.focus()} />
      )}

      <footer className="recorder-actions">
        {stage && <State paused={Boolean(stage.paused)} />}
        {failed && <p className="meetings-status attention">{t("meetings.recorder.startFailed")}</p>}
        {notice && (
          <p className="meetings-status attention" role="alert">
            {t(notice.key, { name: notice.name })}
          </p>
        )}
        <button
          className="meetings-square"
          aria-label={t(stage?.paused ? "meetings.recorder.resume" : "meetings.recorder.pause")}
          aria-pressed={Boolean(stage?.paused)}
          disabled={!recording}
          onClick={() => recording && pauseMeeting(recording.id, !stage?.paused).catch(failedAction)}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: pauseIcon }} />
        </button>
        <button
          className="meetings-square"
          aria-label={t("meetings.recorder.stop")}
          disabled={!recording}
          onClick={() =>
            recording &&
            stopMeeting(recording.id).then((kept) => kept || setNotice({ key: "meetings.recorder.tooShort" }), failedAction)
          }
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: stopIcon }} />
        </button>
        <button className="meetings-button primary" disabled={!others || Boolean(stage)} onClick={start}>
          {t("meetings.recorder.start")}
        </button>
      </footer>
      {stage && <Stopwatch ms={elapsed(stage, time)} />}
    </section>
  );
}

/** "Recording" or "Paused", as Meeting Transcriber says it beside the buttons. */
export function State({ paused }: { paused: boolean }) {
  const { t } = useTranslation();
  return (
    <p className={`meetings-status ${paused ? "waiting" : "working"}`} role="status">
      {!paused && <span className="meeting-dot" aria-hidden />} {t(paused ? "meetings.recorder.isPaused" : "meetings.recorder.isRecording")}
    </p>
  );
}

/** How long it has recorded, in Meeting Transcriber's big monospace stopwatch (R5-30). */
export function Stopwatch({ ms }: { ms: number }) {
  const { t } = useTranslation();
  return (
    <p className="recorder-stopwatch" role="timer" aria-label={t("meetings.recorder.elapsed")}>
      {clock(ms)}
    </p>
  );
}

/** One side of the card: its name and choice, its meter with the peak, and the reading under it. */
export function Channel(props: { name: string; reading: Reading; meter: string; paused?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  // Paused, nothing is heard; and a peak shows only beside a sound, never left from an earlier one (R5-29).
  const level = props.paused ? null : props.reading.level;
  const heard = level !== null && level > SILENCE;
  const peak = heard ? props.reading.peak : null;
  return (
    <div className="recorder-channel">
      <div className="recorder-choice">
        <span className="recorder-name">{props.name}</span>
        {props.children}
      </div>
      <LevelMeter level={level} peak={peak} label={props.meter} />
      <p className="recorder-reading">
        <span>
          {props.paused
            ? t("meetings.recorder.isPaused")
            : heard
              ? t("meetings.recorder.dbfs", { value: level.toFixed(1) })
              : t("meetings.recorder.nothing")}
        </span>
        {peak !== null && peak > SILENCE && (
          <span className="recorder-peak">{t("meetings.recorder.peak", { value: peak.toFixed(1) })}</span>
        )}
      </p>
    </div>
  );
}

function Captions({ id }: { id: string }) {
  const { t } = useTranslation();
  const caption = useCaptions().find((c) => c.id === id);
  if (!caption) return null;
  return (
    <div className="meetings-captions" aria-live="polite" aria-label={t("meetings.captions.title")}>
      <CaptionText caption={caption} />
    </div>
  );
}
