import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  answerMeetingPrompt,
  meetingRecordingDefaults,
  startMeeting,
  type CurrentMeeting,
  type RecordingDefaults,
} from "../api/meetings";
import { meetingsSettings, setMeetingsSettings, type MeetingsPrefs } from "../api/meetingsSettings";
import {
  micChoices,
  micOf,
  micValue,
  othersChoices,
  othersOf,
  othersValue,
  rememberedMic,
  rememberedOthers,
} from "./choice";
import "./dot.css";
import "./Recorder.css";
import { LevelMeter } from "./LevelMeter";
import { Picker } from "../common/Picker";
import { clock } from "./live";
import { useDevices, useLevels, type Reading } from "./meter";
import { RecordingColumn } from "./RecordingColumn";
import { openMeetingsSettings } from "./settingsLink";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

const LANGUAGES = ["multi", "es", "en"] as const;
/** RF-29: how many meetings record at once from the view. */
const MAX_RECORDINGS = 2;

type Recording = Extract<CurrentMeeting["stage"], { kind: "recording" }>;

/**
 * The recording area (RF-27, RF-28, RF-29, RF-30): one card per meeting recording now, one below the other, and
 * "Record another" while fewer than `MAX_RECORDINGS` record; with none, the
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
          {recordings.length < MAX_RECORDINGS && <RecordAnother recordings={recordings} devices={devices} />}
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

/**
 * RF-29 "Record another": the audio picker the cards use, without the sources already recorded; the pick starts a
 * recording with the first one's microphone (changeable on its card).
 */
function RecordAnother({ recordings, devices }: { recordings: CurrentMeeting[]; devices: ReturnType<typeof useDevices> }) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  // The button gives way to the picker, open.
  useEffect(() => {
    if (picking) picker.current?.click();
  }, [picking]);
  const stages = recordings.map((m) => m.stage as Recording);
  const heard = stages.map((stage) => othersValue(stage.others));
  const choices = othersChoices(t, devices.sources, "", null).filter((c) => !heard.includes(c.value));
  const start = (value: string) => {
    const others = othersOf(value, devices.sources);
    if (!others) return;
    setStarting(true);
    setFailed(false);
    startMeeting(others, stages[0].mic)
      .then(() => setPicking(false), () => setFailed(true))
      .finally(() => setStarting(false));
  };

  return (
    <div className="recorder-another">
      {picking ? (
        <Picker
          buttonRef={picker}
          label={t("meetings.recorder.others")}
          value=""
          placeholder={t("meetings.recorder.others")}
          disabled={starting}
          onOpen={devices.reload}
          onChange={start}
          choices={choices}
        />
      ) : (
        <Button className="owl-button outline" onClick={() => setPicking(true)}>
          {t("meetings.recorder.recordAnother")}
        </Button>
      )}
      {failed && <p className="meetings-status attention">{t("meetings.recorder.startFailed")}</p>}
    </div>
  );
}

/** "Record a meeting": the sources and their live levels, the language, and Start. */
function Setup({ devices }: { devices: ReturnType<typeof useDevices> }) {
  const { t } = useTranslation();
  const { sources, mics, reload } = devices;
  const [defaults, setDefaults] = useState<RecordingDefaults | null>(null);
  const [othersChoice, setOthers] = useState<string | null>(null);
  const [micChoice, setMic] = useState<string | null>(null);
  // Deepgram's language is the one saved in Meetings settings; this picker reads and writes it.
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
        <Channel name={t("meetings.recorder.others")} reading={readings.app} meter={t("meetings.recorder.meterOthers")}>
          <Picker
            label={t("meetings.recorder.others")}
            value={othersPicked}
            onOpen={reload}
            onChange={setOthers}
            choices={othersChoices(t, sources, othersPicked, null)}
          />
        </Channel>
        <Channel name={t("meetings.recorder.me")} reading={readings.mic} meter={t("meetings.recorder.meterMe")}>
          <Picker label={t("meetings.recorder.me")} value={micValue(mic)} onOpen={reload} onChange={setMic} choices={micChoices(t, mics)} />
        </Channel>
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

/** One channel: its name and (in the card) its source picker on one line, then its meter and readings. */
export function Channel(props: { name: string; reading: Reading; meter: string; paused?: boolean; children?: ReactNode }) {
  // Paused, nothing is heard (R5-29).
  const { level, said } = props.paused ? { level: null, said: null } : props.reading;
  return (
    <div className="recorder-channel">
      <div className="recorder-choice">
        <span className="recorder-name">{props.name}</span>
        {props.children}
      </div>
      <LevelMeter level={level} said={said} label={props.meter} />
    </div>
  );
}
