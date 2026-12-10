import { useState } from "react";
import { useTranslation } from "react-i18next";
import { setMeetingVoices, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import type { Line } from "./entries";
import { longClock, stamp } from "./live";
import type { useAudio } from "./Player";
import { ME, voiceNumber } from "./Transcript";

/** How long a voice's sample plays. */
const SAMPLE_MS = 15_000;

/** Each voice in the transcript, the mic first: how many turns and its longest line as a sample. */
export function voices(lines: Line[]) {
  const found = new Map<string, Line[]>();
  for (const line of lines) if (line.speaker) found.set(line.speaker, [...(found.get(line.speaker) ?? []), line]);
  return [...found.entries()]
    .sort(([a], [b]) => (a === ME ? -1 : b === ME ? 1 : a.localeCompare(b, undefined, { numeric: true })))
    .map(([voice, said]) => ({
      voice,
      turns: said.length,
      sample: said.reduce((longest, line) => (line.text.length > longest.text.length ? line : longest)),
    }));
}

interface Props {
  meeting: PastMeeting;
  lines: Line[];
  past: PastMeeting[];
  audio: ReturnType<typeof useAudio>;
  onDone: (saved: boolean) => void;
}

/** "Who is who", as Meeting Transcriber's: a name for each voice, with a sample to hear it. */
export function WhoIsWho({ meeting, lines, past, audio, onDone }: Props) {
  const { t } = useTranslation();
  const [names, setNames] = useState(meeting.voices);
  const known = [...new Set(past.flatMap((m) => Object.values(m.voices)))].sort();
  const label = (voice: string) =>
    voice === ME ? t("meetings.who.mic") : t("meetings.who.voice", { n: voiceNumber(voice) ?? voice });

  return (
    <article className="meetings-who">
      <header className="meetings-detail-head">
        <div>
          <h1>{t("meetings.who.title")}</h1>
          <p className="meetings-data">{`${meeting.title ?? meeting.context} · ${stamp(meeting.started_at_ms)}`}</p>
        </div>
      </header>
      <section className="meetings-card meetings-voices">
        <datalist id="meetings-names">
          {known.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {voices(lines).map(({ voice, turns, sample }) => {
          const from = sample.ms;
          return (
            <div key={voice} className="meetings-voice">
              <div className="meetings-voice-text">
                <h2>
                  {label(voice)}
                  {voice === ME && <span className="meetings-badge">{t("meetings.who.oneVoice")}</span>}
                </h2>
                <p className="meetings-data">{t("meetings.who.turns", { count: turns })}</p>
                <p className="meetings-said meetings-sample">{sample.text}</p>
                {sample.at && audio.available !== false && (
                  <p className="meetings-voice-play">
                    <button className="meetings-button" onClick={() => audio.play(from, from + SAMPLE_MS)}>
                      {t("meetings.who.play")}
                    </button>
                    <span className="meetings-data">{`${longClock(from)} – ${longClock(from + SAMPLE_MS)}`}</span>
                  </p>
                )}
              </div>
              <input
                className="meetings-select"
                list="meetings-names"
                aria-label={t("meetings.who.name", { voice: label(voice) })}
                value={names[voice] ?? ""}
                onChange={(event) => setNames({ ...names, [voice]: event.target.value })}
              />
            </div>
          );
        })}
        <footer className="meetings-dialog-actions">
          <button className="meetings-text-button" onClick={() => onDone(false)}>
            {t("meetings.who.cancel")}
          </button>
          <button
            className="meetings-button primary"
            onClick={() => setMeetingVoices(meeting.id, names).then(() => onDone(true), () => onDone(false))}
          >
            {t("meetings.who.save")}
          </button>
        </footer>
      </section>
    </article>
  );
}
