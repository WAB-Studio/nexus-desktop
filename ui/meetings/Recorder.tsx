import pauseIcon from "@fluentui/svg-icons/icons/pause_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/stop_20_regular.svg?raw";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  answerMeetingPrompt,
  pauseMeeting,
  startMeeting,
  stopMeeting,
  type Caption,
  type CurrentMeeting,
} from "../api/meetings";
import "./dot.css";
import "./Recorder.css";
import { LevelMeter, SILENCE } from "./LevelMeter";
import { clock, useCaptions, useClock } from "./live";
import { useDevices, useLevels, useStored, type Reading } from "./meter";

const LANGUAGES = ["multi", "es", "en"] as const;

/**
 * "Record a meeting", as Meeting Transcriber's main window (RF-27, RF-28, RF-30): what to record from the
 * others and from me, each with its live level, and Start. Recording only ever starts from that click.
 */
export function Recorder({ now }: { now: CurrentMeeting[] }) {
  const { t } = useTranslation();
  const { sources, mics, reload } = useDevices();
  const [app, setApp] = useStored("meetings.source");
  const [chosen, setChosen] = useState<number | null>(null);
  const [mic, setMic] = useStored("meetings.mic");
  const [language, setLanguage] = useStored("meetings.language");
  const [failed, setFailed] = useState(false);

  const source = sources.find((s) => s.process_id === chosen) ?? sources.find((s) => s.name === app) ?? sources[0];
  const micId = mics.some((m) => m.id === mic) ? mic : null;
  const readings = useLevels(source?.process_id ?? null, micId);
  const recording = now.find((m) => m.stage.kind === "recording");
  const stage = recording?.stage.kind === "recording" ? recording.stage : null;
  const time = useClock(Boolean(stage));
  const asking = now.filter((m) => m.stage.kind === "asking");

  const start = () => {
    if (!source) return;
    setFailed(false);
    startMeeting(source, micId, language && language !== "multi" ? language : null).catch(() => setFailed(true));
  };
  const elapsed = stage ? clock(time - stage.started_at_ms) : "";

  return (
    <section className="meetings-card recorder" aria-labelledby="recorder-title">
      <header className="recorder-head">
        <h1 id="recorder-title">{t("meetings.recorder.title")}</h1>
        <div className="recorder-tools">
          <select
            className="meetings-select"
            aria-label={t("meetings.recorder.language")}
            value={language ?? "multi"}
            onChange={(event) => setLanguage(event.target.value)}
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
        <Channel name={t("meetings.recorder.others")} reading={readings.app} meter={t("meetings.recorder.meterOthers")}>
          <select
            className="meetings-select"
            aria-label={t("meetings.recorder.others")}
            value={source?.process_id ?? ""}
            disabled={Boolean(stage)}
            onMouseDown={reload}
            onChange={(event) => {
              const next = sources.find((s) => s.process_id === Number(event.target.value));
              setChosen(next?.process_id ?? null);
              setApp(next?.name ?? null);
            }}
          >
            {sources.length === 0 && <option value="">{t("meetings.recorder.noSources")}</option>}
            {sources.map((s) => (
              <option key={`${s.process_id}|${s.title}`} value={s.process_id}>
                {`${s.name} · ${s.title}`}
              </option>
            ))}
          </select>
        </Channel>
        <span className="recorder-divider" aria-hidden />
        <Channel name={t("meetings.recorder.me")} reading={readings.mic} meter={t("meetings.recorder.meterMe")} peak>
          <select
            className="meetings-select"
            aria-label={t("meetings.recorder.me")}
            value={micId ?? ""}
            disabled={Boolean(stage)}
            onMouseDown={reload}
            onChange={(event) => setMic(event.target.value || null)}
          >
            {mics.length === 0 && <option value="">{t("meetings.recorder.defaultOnly")}</option>}
            {mics.map((m) => (
              <option key={m.id} value={m.default ? "" : m.id}>
                {m.default ? t("meetings.recorder.defaultMic", { name: m.name }) : m.name}
              </option>
            ))}
          </select>
        </Channel>
      </div>

      {asking.map((meeting) => (
        <div key={meeting.id} className="recorder-ask">
          <span>
            {t("meetings.question.record")} <span className="meetings-data">{meeting.title || t(`meetings.apps.${meeting.app}`)}</span>
          </span>
          <button className="meetings-button" onClick={() => answerMeetingPrompt(meeting.id, "not_now")}>
            {t("meetings.answer.not_now")}
          </button>
          <button className="meetings-button primary" onClick={() => answerMeetingPrompt(meeting.id, "record")}>
            {t("meetings.answer.record")}
          </button>
        </div>
      ))}
      {recording && <Captions id={recording.id} />}

      <footer className="recorder-actions">
        {failed && <p className="meetings-status attention">{t("meetings.recorder.startFailed")}</p>}
        <button
          className="meetings-square"
          aria-label={t(stage?.paused ? "meetings.recorder.resume" : "meetings.recorder.pause")}
          aria-pressed={Boolean(stage?.paused)}
          disabled={!recording}
          onClick={() => recording && pauseMeeting(recording.id, !stage?.paused).catch(() => {})}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: pauseIcon }} />
        </button>
        <button
          className="meetings-square"
          aria-label={t("meetings.recorder.stop")}
          disabled={!recording}
          onClick={() => recording && stopMeeting(recording.id).catch(() => {})}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: stopIcon }} />
        </button>
        {stage ? (
          <span className="meetings-button primary recording" role="timer">
            <span className="meeting-dot" aria-hidden />
            {t(stage.paused ? "meetings.recorder.paused" : "meetings.recorder.recording", { time: elapsed })}
          </span>
        ) : (
          <button className="meetings-button primary" disabled={!source} onClick={start}>
            {t("meetings.recorder.start")}
          </button>
        )}
      </footer>
    </section>
  );
}

/** One side of the card: its name and choice, its meter, and the reading under it. */
function Channel(props: { name: string; reading: Reading; meter: string; peak?: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const { level, peak } = props.reading;
  const heard = level !== null && level > SILENCE;
  return (
    <div className="recorder-channel">
      <div className="recorder-choice">
        <span className="recorder-name">{props.name}</span>
        {props.children}
      </div>
      <LevelMeter level={level} peak={props.peak ? peak : null} label={props.meter} />
      <p className="recorder-reading">
        <span>{heard ? t("meetings.recorder.dbfs", { value: level.toFixed(1) }) : t("meetings.recorder.nothing")}</span>
        {props.peak && peak !== null && peak > SILENCE && (
          <span className="recorder-peak">{t("meetings.recorder.peak", { value: peak.toFixed(1) })}</span>
        )}
      </p>
    </div>
  );
}

function Captions({ id }: { id: string }) {
  const { t } = useTranslation();
  const caption: Caption | undefined = useCaptions().find((c) => c.id === id);
  if (!caption || (caption.lines.length === 0 && !caption.partial)) return null;
  return (
    <div className="meetings-captions" aria-live="polite" aria-label={t("meetings.captions.title")}>
      {caption.lines.map((line, index) => (
        <p key={index}>{line}</p>
      ))}
      {caption.partial && <p className="partial">{caption.partial}</p>}
    </div>
  );
}
