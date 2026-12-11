import back from "@fluentui/svg-icons/icons/chevron_left_20_regular.svg?raw";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingPeople, type Person } from "../api/meetingDirectory";
import { errorCode } from "../api/errors";
import { setMeetingVoices, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import type { Line } from "./entries";
import { clock, isoStamp } from "./live";
import type { useAudio } from "./Player";
import { clipsOf, SAMPLE_MS, type Clip } from "./stretches";
import { Picker } from "./Picker";
import { ME, voiceNumber } from "./Transcript";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Skeleton } from "../common/Skeleton";

/** The dropdown's "New…": no name can be this. */
const NEW = "\u0000new";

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

/** Who took part, as Meeting Transcriber's card shows them: voices put on the same person are one row. */
export function participants(lines: Line[], speaker: (voice: string) => string) {
  const turns = new Map<string, number>();
  for (const { voice, turns: said } of voices(lines)) turns.set(speaker(voice), (turns.get(speaker(voice)) ?? 0) + said);
  return [...turns.entries()].map(([name, count]) => ({ name, turns: count }));
}

interface Props {
  meeting: PastMeeting;
  lines: Line[];
  audio: ReturnType<typeof useAudio>;
  /** The voice to name, opened from its "Voice n" link: scrolled to, its picker focused. */
  focus?: string;
  onDone: (saved: boolean) => void;
}

/** "Who is who", as Meeting Transcriber's: a person for each voice, from a dropdown of people or named anew,
 * with a sample to hear it. The microphone starts as me. */
export function WhoIsWho({ meeting, lines, audio, focus, onDone }: Props) {
  const { t } = useTranslation();
  const [names, setNames] = useState(meeting.voices);
  const [people, setPeople] = useState<Person[]>([]);
  // The people to choose from: until they are read, the voices' shape instead of empty pickers.
  const [loaded, setLoaded] = useState(false);
  const saving = useAction(() =>
    setMeetingVoices(meeting.id, names).then(
      () => onDone(true),
      (e) => setError(errorCode(e)),
    ),
  );
  // Voices being named anew, typed instead of chosen.
  const [typing, setTyping] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The sample playing, by where it starts: its button is Pause while it plays.
  const [heard, setHeard] = useState<number | null>(null);
  // Leaving the page stops what it plays and lets the stream go.
  useEffect(() => audio.stop, []);
  const me = people.find((person) => person.me);
  // R4-12: your own name, typed for another voice, would merge it with you; "This is me" in the list says it.
  const typedAsMe = typing.some(
    (voice) => voice !== ME && !!me && names[voice]?.trim().toLowerCase() === me.name.toLowerCase(),
  );
  useEffect(() => {
    meetingPeople().then((list) => {
      setLoaded(true);
      setPeople(list);
      const me = list.find((person) => person.me);
      if (me && lines.some((line) => line.speaker === ME)) setNames((now) => (now[ME] ? now : { ...now, [ME]: me.name }));
    }, () => setLoaded(true));
  }, [lines]);
  const choose = (voice: string, value: string) => {
    if (value !== NEW) return setNames({ ...names, [voice]: value });
    setTyping([...typing, voice]);
    setNames({ ...names, [voice]: "" });
  };
  const label = (voice: string) =>
    voice === ME ? t("meetings.who.mic") : t("meetings.who.voice", { n: voiceNumber(voice) ?? voice });

  return (
    <article className="meetings-who-page">
      {/* As the meeting's page: the way back above the title, everything on one left edge. */}
      <header className="meetings-who-head">
        <button className="meetings-back" onClick={() => onDone(false)}>
          <span aria-hidden dangerouslySetInnerHTML={{ __html: back }} />
          {t("meetings.who.back")}
        </button>
        <h1>{t("meetings.who.title")}</h1>
        <p className="meetings-data">{`${meeting.title ?? meeting.context} · ${isoStamp(meeting.started_at_ms)}`}</p>
      </header>
      <section className="meetings-card meetings-voices">
        {!loaded && <Skeleton count={voices(lines).length} />}
        {loaded && voices(lines).map(
({ voice, turns, sample }) => {
          // R5-14: a sample where nobody talks over the voice, and other stretches to hear it again.
          const { clip, more } = clipsOf(voice, lines);
          const playable = audio.available !== false;
          const play = ({ from, to }: Clip) => {
            const playing = audio.playing && heard === from;
            return (
              <p key={from} className="meetings-voice-play">
                <button
                  className="meetings-button"
                  aria-pressed={playing}
                  onClick={() => {
                    if (playing) return audio.pause();
                    setHeard(from);
                    // One element for every sample: this one takes the place of any other playing.
                    audio.play(from, to);
                  }}
                >
                  {t(playing ? "meetings.who.pause" : "meetings.who.play")}
                </button>
                <span className="meetings-data">{`${clock(from)} – ${clock(to)}`}</span>
              </p>
            );
          };
          return (
            <div
              key={voice}
              className="meetings-voice"
              ref={(card) => {
                if (card && voice === focus && !card.contains(document.activeElement)) {
                  card.scrollIntoView({ block: "center" });
                  card.querySelector<HTMLElement>(".picker-button, input")?.focus();
                }
              }}
            >
              <div className="meetings-voice-text">
                <h2>
                  {label(voice)}
                  {voice === ME && <span className="meetings-badge">{t("meetings.who.oneVoice")}</span>}
                </h2>
                <p className="meetings-data">{t("meetings.who.turns", { count: turns })}</p>
                <p className="meetings-said meetings-sample">{sample.text}</p>
                {!clip && <p className="meetings-data">{t("meetings.who.neverAlone")}</p>}
                {playable && (
                  <div className="meetings-voice-clips">
                    {play(clip ?? { from: sample.ms, to: Math.min(sample.endMs, sample.ms + SAMPLE_MS) })}
                    {more.length > 0 && <p className="meetings-voice-more">{t("meetings.who.otherStretches")}</p>}
                    {more.map(play)}
                  </div>
                )}
              </div>
              {typing.includes(voice) ? (
                <input
                  className="meetings-select"
                  autoFocus
                  placeholder={t("meetingsDirectory.who.newName")}
                  aria-label={t("meetings.who.name", { voice: label(voice) })}
                  value={names[voice] ?? ""}
                  onChange={(event) => setNames({ ...names, [voice]: event.target.value })}
                />
              ) : (
                <span className="meetings-voice-name">
                  <Picker
                    label={t("meetings.who.name", { voice: label(voice) })}
                    value={names[voice] ?? ""}
                    onChange={(value) => choose(voice, value)}
                    choices={[
                      // Unnamed, the microphone is "You", as the transcript calls it (R3-06).
                      { value: "", label: t(voice === ME ? "meetings.detail.me" : "meetingsDirectory.who.nobody") },
                      ...people.map((person) => ({
                        value: person.name,
                        label: !person.me
                          ? person.name
                          : t(voice === ME ? "meetingsDirectory.who.isMe" : "meetingsDirectory.who.thisIsMe", {
                              name: person.name,
                            }),
                      })),
                      ...(names[voice] && !people.some((person) => person.name === names[voice])
                        ? [{ value: names[voice], label: names[voice] }]
                        : []),
                      { value: NEW, label: t("meetingsDirectory.who.new") },
                    ]}
                  />
                </span>
              )}
            </div>
          );
        })}
        {(error || typedAsMe) && (
          <p className="meetings-status attention" role="alert">
            {typedAsMe
              ? t("meetingsDirectory.who.typedMe", { name: me?.name })
              : t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
          </p>
        )}
        <footer className="meetings-dialog-actions">
          <button className="meetings-text-button" onClick={() => onDone(false)}>
            {t("meetings.who.cancel")}
          </button>
          <Button
            className="meetings-button primary"
            disabled={typedAsMe}
            pending={saving.pending}
            onClick={() => void saving.run()}
          >
            {t("meetings.who.save")}
          </Button>

        </footer>
      </section>
    </article>
  );
}
