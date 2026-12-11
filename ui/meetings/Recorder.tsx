import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  answerMeetingPrompt,
  meetingRecordingDefaults,
  startMeeting,
  type CurrentMeeting,
  type RecordingDefaults,
} from "../api/meetings";
import { meetingsSettings, setMeetingsSettings, type MeetingsPrefs } from "../api/meetingsSettings";
import { micChoices, micOf, micValue, othersChoices, othersOf, rememberedMic, rememberedOthers } from "./choice";
import "./dot.css";
import "./Recorder.css";
import { LevelMeter, SILENCE } from "./LevelMeter";
import { Picker } from "./Picker";
import { clock } from "./live";
import { useDevices, useLevels, type Reading } from "./meter";
import { RecordingColumn } from "./RecordingColumn";
import { openMeetingsSettings } from "./settingsLink";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

const LANGUAGES = ["multi", "es", "en"] as const;

/**
 * The recording area (RF-27, RF-28, RF-30): one column per meeting recording now, side by side; with none, the
 * card to start one, what to record from the others (one program or all audio) and from me (a microphone or none),
 * each with its live level. The choices start as remembered from the last meeting. Recording only ever starts from
 * that click.
 */
export function Recorder({ now }: { now: CurrentMeeting[] }) {
  const { t } = useTranslation();
  const devices = useDevices();
  const recordings = now.filter((m) => m.stage.kind === "recording");
  const asking = now.filter((m) => m.stage.kind === "asking");
  const [failed, setFailed] = useState(false);
  const failedAction = () => setFailed(true);

  return (
    <>
      {recordings.length > 0 ? (
        <section className="recorder-now" aria-labelledby="recorder-now-title">
          <div className="recorder-now-head">
            <span className="meeting-dot" aria-hidden />
            <h2 id="recorder-now-title">{t("meetings.live.title")}</h2>
            {recordings.length > 1 && (
              <span className="recorder-badge">{t("meetings.recorder.atOnce", { count: recordings.length })}</span>
            )}
          </div>
          <div className="recorder-columns">
            {recordings.map((meeting) => (
              <RecordingColumn
                key={meeting.id}
                meeting={meeting}
                others={recordings.filter((other) => other.id !== meeting.id)}
                devices={devices}
              />
            ))}
          </div>
        </section>
      ) : (
        <Setup devices={devices} />
      )}
      {asking.map((meeting) => (
        <Ask key={meeting.id} meeting={meeting} onFailed={failedAction} />
      ))}
      {failed && (
        <p className="meetings-status attention" role="alert">
          {t("meetings.errors.failed")}
        </p>
      )}
    </>
  );
}

/** "Record a meeting": the sources and their live levels, the language, and Start. */
function Setup({ devices }: { devices: ReturnType<typeof useDevices> }) {
  const { t } = useTranslation();
  const { sources, mics, reload } = devices;
  const [defaults, setDefaults] = useState<RecordingDefaults | null>(null);
  const [othersChoice, setOthers] = useState<string | null>(null);
  const [micChoice, setMic] = useState<string | null>(null);
  // Deepgram's language is Settings › Meetings' one; this picker reads and writes it.
  const [prefs, setPrefs] = useState<MeetingsPrefs | null>(null);
  // Said before Start: without a key the meeting records but gets no captions or transcript.
  const [hasKey, setHasKey] = useState(true);
  const [failed, setFailed] = useState(false);
  // From the click until the core answers: a second click must not start a second recording (R5-17).
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    meetingRecordingDefaults().then(setDefaults, () => {});
    meetingsSettings().then((view) => {
      setPrefs(view.settings);
      setHasKey(view.transcribes);
    }, () => {});
  }, []);

  const othersPicked = othersChoice ?? rememberedOthers(defaults, sources);
  const others = othersOf(othersPicked, sources);
  const mic = micOf(micChoice ?? rememberedMic(defaults), mics);
  const language = prefs?.language ?? "multi";
  const readings = useLevels(null, others, mic);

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
        <h2 id="recorder-title">{t("meetings.recorder.title")}</h2>
        <div className="recorder-tools">
          <Picker
            label={t("meetings.recorder.language")}
            value={language}
            disabled={!prefs}
            onChange={pickLanguage}
            choices={LANGUAGES.map((code) => ({ value: code, label: t(`meetings.recorder.languages.${code}`) }))}
          />
          <span className="recorder-model" title={t("meetings.recorder.modelLabel")}>
            {t("meetings.recorder.model")}
          </span>
        </div>
      </header>
      <div className="recorder-channels">
        <div className="recorder-channel">
          <span className="recorder-name">{t("meetings.recorder.others")}</span>
          <Picker
            label={t("meetings.recorder.others")}
            value={othersPicked}
            onOpen={reload}
            onChange={setOthers}
            choices={othersChoices(t, sources, othersPicked, null)}
          />
          <Channel name={t("meetings.recorder.others")} reading={readings.app} meter={t("meetings.recorder.meterOthers")} />
        </div>
        <div className="recorder-channel">
          <span className="recorder-name">{t("meetings.recorder.me")}</span>
          <Picker label={t("meetings.recorder.me")} value={micValue(mic)} onOpen={reload} onChange={setMic} choices={micChoices(t, mics)} />
          <Channel name={t("meetings.recorder.me")} reading={readings.mic} meter={t("meetings.recorder.meterMe")} />
        </div>
      </div>
      {!hasKey && (
        <div className="recorder-ask">
          <p className="meetings-status attention">{t("meetings.recorder.noKey")}</p>
          <button className="meetings-button" onClick={() => openMeetingsSettings("deepgram")}>
            {t("meetings.recorder.addKey")}
          </button>
        </div>
      )}
      <footer className="recorder-actions">
        {failed && <p className="meetings-status attention">{t("meetings.recorder.startFailed")}</p>}
        <Button className="owl-button" disabled={!others} pending={starting} onClick={start}>
          {t("meetings.recorder.start")}
        </Button>
      </footer>
    </section>
  );
}

/** A meeting detected, asking whether to record it: Not now or Record. */
function Ask({ meeting, onFailed }: { meeting: CurrentMeeting; onFailed: () => void }) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<"not_now" | "record" | null>(null);
  const answering = useAction((answer: "not_now" | "record") => {
    setChoice(answer);
    return answerMeetingPrompt(meeting.id, answer).catch(onFailed);
  });
  return (
    <div className="meetings-card recorder-ask">
      <span>
        {t("meetings.question.record")} <span className="meetings-data">{t(`meetings.apps.${meeting.app}`)}</span>
      </span>
      {(["not_now", "record"] as const).map((answer) => (
        <Button
          key={answer}
          className={answer === "record" ? "meetings-button primary" : "meetings-button"}
          disabled={answering.pending}
          pending={answering.pending && choice === answer}
          onClick={() => void answering.run(answer)}
        >
          {t(`meetings.answer.${answer}`)}
        </Button>
      ))}
    </div>
  );
}

/** How long it has recorded, big and monospace (R5-30). */

export function Stopwatch({ ms }: { ms: number }) {
  const { t } = useTranslation();
  return (
    <p className="recorder-stopwatch" role="timer" aria-label={t("meetings.recorder.elapsed")}>
      {clock(ms)}
    </p>
  );
}

/** No level to say: silence, a level under the meter's floor, paused, or nothing read yet. */
const NO_LEVEL = "–";

/**
 * One channel's speaker cone, with its name and level under it ("Others −4 dB") and the loudest peak. The cone and
 * the words show the same reading, so a louder number is always a larger ring.
 */
export function Channel(props: { name: string; reading: Reading; meter: string; paused?: boolean }) {
  const { t } = useTranslation();
  // Paused, nothing is heard (R5-29), but the peak so far stays written (R7-04).
  const said = props.paused ? null : props.reading.said;
  const { loudest } = props.reading;
  const heard = (db: number | null): db is number => db !== null && db >= SILENCE;
  const now = heard(said) ? t("meetings.recorder.db", { value: Math.round(said) }) : NO_LEVEL;
  return (
    <div className="recorder-level">
      <LevelMeter level={said} label={props.meter} />
      <span className="recorder-reading">
        {props.name} <span className="recorder-db">{now}</span>
      </span>
      {heard(loudest) && (
        <span className="recorder-peak">{t("meetings.recorder.peak", { value: loudest.toFixed(1) })}</span>
      )}
    </div>
  );
}
