import back from "@fluentui/svg-icons/icons/chevron_left_20_regular.svg?raw";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingPeople, type Person } from "../api/meetingDirectory";
import { errorCode } from "../api/errors";
import { setMeetingVoices, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import type { Line } from "./entries";
import { isoStamp } from "./live";
import type { useAudio } from "./Player";
import { clipsOf, type Clip } from "./stretches";
import { ME, voiceNumber } from "./Transcript";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Skeleton } from "../common/Skeleton";
import { VoiceCard } from "./VoiceCard";
import { Icon } from "../common/Icon";

/** Each voice in the transcript, the mic first: how many turns and its longest line as a sample. */
export function voices(lines: Line[]) {
  const found = new Map<string, Line[]>();
  for (const line of lines) {
    if (!line.speaker) continue;
    const said = found.get(line.speaker);
    if (said) said.push(line);
    else found.set(line.speaker, [line]);
  }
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

/** "Participants", as Meeting Transcriber's: a person for each voice, from a dropdown of people or named anew,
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
  // Voices named anew, typed instead of chosen.
  const [typed, setTyped] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // The sample playing, by where it starts: its button is Pause while it plays.
  const [heard, setHeard] = useState<number | null>(null);
  // R5-14: the samples are worked out once per transcript, not on every key or tick of the player.
  const speakers = useMemo(
    () => voices(lines).map((voice) => ({ ...voice, ...clipsOf(voice.voice, lines) })),
    [lines],
  );
  // The player changes on every tick: the cards get callbacks that read it here instead.
  const player = useRef(audio);
  player.current = audio;
  // Leaving the page stops what it plays and lets the stream go.
  useEffect(() => () => player.current.stop(), []);
  const me = people.find((person) => person.me);
  // R4-12: your own name, typed for another voice, would merge it with you; "This is me" in the list says it.
  const typedAsMe = typed.some(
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
  const onName = useCallback((voice: string, name: string, typing: boolean) => {
    setNames((now) => ({ ...now, [voice]: name }));
    setTyped((now) => [...now.filter((other) => other !== voice), ...(typing ? [voice] : [])]);
  }, []);
  const heardNow = useRef<number | null>(null);
  const onPlay = useCallback((clip: Clip) => {
    const audio = player.current;
    if (audio.playing && heardNow.current === clip.from) return audio.pause();
    heardNow.current = clip.from;
    setHeard(clip.from);
    // One element for every sample: this one takes the place of any other playing.
    audio.play(clip.from, clip.to);
  }, []);
  const label = (voice: string) =>
    voice === ME ? t("meetings.who.mic") : t("meetings.who.voice", { n: voiceNumber(voice) ?? voice });
  const playing = audio.playing ? heard : null;

  return (
    <article className="meetings-who-page">
      {/* As the meeting's page: the way back above the title, everything on one left edge. */}
      <header className="meetings-who-head">
        <button className="meetings-back" onClick={() => onDone(false)}>
          <Icon svg={back} />
          {t("meetings.who.back")}
        </button>
        <h1>{t("meetings.who.title")}</h1>
        <p className="meetings-data">{`${meeting.title ?? meeting.context} · ${isoStamp(meeting.started_at_ms)}`}</p>
      </header>
      <section className="meetings-card meetings-voices">
        {!loaded && <Skeleton count={speakers.length} />}
        {loaded &&
          speakers.map((speaker) => (
            <VoiceCard
              key={speaker.voice}
              speaker={speaker}
              label={label(speaker.voice)}
              name={names[speaker.voice] ?? ""}
              people={people}
              playing={playing}
              playable={audio.available !== false}
              focus={speaker.voice === focus}
              onName={onName}
              onPlay={onPlay}
            />
          ))}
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
