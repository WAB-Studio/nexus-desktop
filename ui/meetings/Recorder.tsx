import pauseIcon from "@fluentui/svg-icons/icons/pause_20_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_20_regular.svg?raw";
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
import { ALL, DEFAULT_MIC, sourceLabel, micOf, micValue, NO_MIC, othersOf, othersValue, rememberedMic, rememberedOthers } from "./choice";
import "./dot.css";
import "./Recorder.css";
import { LevelMeter, SILENCE } from "./LevelMeter";
import { Picker } from "./Picker";
import { clock, elapsed, useCaptions, useClock } from "./live";
import { useDevices, useLevels, type Reading } from "./meter";
import { RecorderNotices } from "./RecorderNotices";
import { openMeetingsSettings } from "./settingsLink";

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
  // Said before Start: without a key the meeting records but gets no captions or transcript.
  const [hasKey, setHasKey] = useState(true);
  const [failed, setFailed] = useState(false);
  const [switching, setSwitching] = useState(false);
  // From the click until the core answers: a second click must not start a second recording (R5-17).
  const [starting, setStarting] = useState(false);
  const othersSelect = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<{ key: string; name?: string } | null>(null);
  useEffect(() => {
    meetingRecordingDefaults().then(setDefaults, () => {});
    meetingsSettings().then((view) => {
      setPrefs(view.settings);
      setHasKey(view.hasDeepgramKey);
    }, () => {});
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
    if (!others || starting) return;
    setStarting(true);
    setFailed(false);
    setNotice(null);
    startMeeting(others, mic)
      .then(
        () => meetingRecordingDefaults().then(setDefaults, () => {}),
        () => setFailed(true),
      )
      .finally(() => setStarting(false));
  };

  return (
    <section className="meetings-card recorder" aria-labelledby="recorder-title">
      <header className="recorder-head">
        <h1 id="recorder-title">{t("meetings.recorder.title")}</h1>
        <div className="recorder-tools">
          <Picker
            label={t("meetings.recorder.language")}
            value={language}
            disabled={Boolean(stage) || !prefs}
            onChange={pickLanguage}
            choices={LANGUAGES.map((code) => ({ value: code, label: t(`meetings.recorder.languages.${code}`) }))}
          />
          <span className="recorder-model" title={t("meetings.recorder.modelLabel")}>
            {t("meetings.recorder.model")}
          </span>
        </div>
      </header>

      <div className="recorder-channels">
        <Channel name={t("meetings.recorder.others")} reading={readings.app} paused={stage?.paused} meter={t("meetings.recorder.meterOthers")}>
          <Picker
            buttonRef={othersSelect}
            label={t("meetings.recorder.others")}
            value={othersPicked}
            disabled={switching}
            onOpen={reload}
            onChange={pickOthers}
            choices={[
              { value: ALL, label: t("meetings.recorder.allAudio") },
              ...(recorded && !sources.some((s) => s.process_id === recorded.process_id)
                ? [{ value: othersPicked, label: recorded.title || recorded.name }]
                : []),
              ...sources.map((s) => ({
                value: String(s.process_id),
                label: s.playing ? t("meetings.recorder.playing", { name: sourceLabel(s) }) : sourceLabel(s),
              })),
            ]}
          />
        </Channel>
        <Channel name={t("meetings.recorder.me")} reading={readings.mic} paused={stage?.paused} meter={t("meetings.recorder.meterMe")}>
          <Picker
            label={t("meetings.recorder.me")}
            value={micValue(mic)}
            disabled={switching}
            onOpen={reload}
            onChange={pickMic}
            choices={[
              { value: NO_MIC, label: t("meetings.recorder.noMic") },
              ...(mics.some((m) => m.default) ? [] : [{ value: DEFAULT_MIC, label: t("meetings.recorder.defaultOnly") }]),
              ...mics.map((m) => ({
                value: m.default ? DEFAULT_MIC : m.id,
                label: m.default ? t("meetings.recorder.defaultMic", { name: m.name }) : m.name,
              })),
            ]}
          />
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

      {!recording && !hasKey && (
        <div className="recorder-ask">
          <p className="meetings-status attention">{t("meetings.recorder.noKey")}</p>
          <button className="meetings-button" onClick={() => openMeetingsSettings("deepgram")}>
            {t("meetings.recorder.addKey")}
          </button>
        </div>
      )}

      <footer className="recorder-actions">
        {failed && <p className="meetings-status attention">{t("meetings.recorder.startFailed")}</p>}
        {notice && (
          <p className="meetings-status attention" role="alert">
            {t(notice.key, { name: notice.name })}
          </p>
        )}
        <button
          className="meetings-square"
          aria-label={t(stage?.paused ? "meetings.recorder.resume" : "meetings.recorder.pause")}
          disabled={!recording}
          onClick={() => recording && pauseMeeting(recording.id, !stage?.paused).catch(failedAction)}
        >
          {/* Paused, the same square carries on: MT's ▷, no fill (R6-11). */}
          <span aria-hidden dangerouslySetInnerHTML={{ __html: stage?.paused ? playIcon : pauseIcon }} />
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
        <button className="meetings-button primary" disabled={!others || Boolean(stage) || starting} onClick={start}>
          {t("meetings.recorder.start")}
        </button>
      </footer>
      {stage && <Stopwatch ms={elapsed(stage, time)} />}
    </section>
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

/** As the core reports silence (or nothing read). */
const NOTHING = -100;
/** MT's words for a level under the meter's floor: a number there means nothing. */
const BELOW_THE_FLOOR = "–";

/** One side of the card: its name and choice, its meter with the loudest peak, and the readings under it. */
export function Channel(props: { name: string; reading: Reading; meter: string; paused?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  // Paused, nothing is heard (R5-29).
  const { level, loudest, said } = props.paused ? { level: null, loudest: null, said: null } : props.reading;
  const words = (db: number) => (db < SILENCE ? BELOW_THE_FLOOR : db.toFixed(1));
  return (
    <div className="recorder-channel">
      <div className="recorder-choice">
        <span className="recorder-name">{props.name}</span>
        {props.children}
      </div>
      <LevelMeter level={level} loudest={loudest} label={props.meter} />
      <p className="recorder-reading">
        <span>
          {/* Paused, nothing is heard: MT's "nothing", no word of its own (R6-11). */}
          {props.paused || (said !== null && said <= NOTHING)
            ? t("meetings.recorder.nothing")
            : said === null || said < SILENCE
              ? BELOW_THE_FLOOR
              : t("meetings.recorder.dbfs", { value: words(said) })}
        </span>
        {loudest !== null && loudest > NOTHING && (
          <span className="recorder-peak">{t("meetings.recorder.peak", { value: words(loudest) })}</span>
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
