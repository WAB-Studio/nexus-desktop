import collapseIcon from "@fluentui/svg-icons/icons/chevron_up_20_regular.svg?raw";
import expandIcon from "@fluentui/svg-icons/icons/chevron_down_20_regular.svg?raw";
import { createContext, useContext, useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { meetingTranscript, type PastMeeting } from "../api/meetings";
import { CorrectWord } from "./CorrectWord";
import { toLines, type Line } from "./entries";
import { VirtualRows } from "./VirtualRows";
import { Skeleton } from "../common/Skeleton";

/** The transcript's turns (RF-32), read when the meeting opens (and again with `reload`); `undefined` while they
 * load, `null` when there are none. */
export function useTranscript(id: string, reload = 0): Line[] | null | undefined {
  const [lines, setLines] = useState<Line[] | null | undefined>(undefined);
  useEffect(() => {
    setLines(undefined);
    meetingTranscript(id).then(
      (turns) => setLines(turns.length ? toLines(turns) : null),
      () => setLines(null),
    );
  }, [id, reload]);
  return lines;
}

/** The microphone's voice: the user (Meeting Transcriber's label). */
export const ME = "ch1:speaker_0";

/** The number people read for a voice label: `ch0:speaker_0` is voice 1; `null` for any other label. */
export const voiceNumber = (voice: string) => {
  const n = voice.match(/^ch\d+:speaker_(\d+)$/);
  return n ? Number(n[1]) + 1 : null;
};

/** Opens Who is who on one voice, to name it; `null` where there is no Who is who to open. */
export const NameVoice = createContext<((voice: string) => void) | null>(null);

/** A voice as the page shows it: its name (the microphone's is "You") as plain text; unnamed, "Voice n" as a link to
 * name it in Who is who. Read from the names at each render, so a name given shows everywhere at once. */
export function VoiceName({ voice, names }: { voice: string; names: Record<string, string> }) {
  const speaker = useSpeaker(names);
  const name = useContext(NameVoice);
  if (names[voice] || voice === ME || !name || voiceNumber(voice) === null) return <>{speaker(voice)}</>;
  return (
    <button className="meetings-voice-link" onClick={() => name(voice)}>
      {speaker(voice)}
    </button>
  );
}

/** Text naming voices by their stable keys (`ch1:speaker_0`), as Claude's summary does: each key shown as `VoiceName`. */
export function WithVoices({ text, names }: { text: string; names: Record<string, string> }) {
  // Split on a capturing group: the keys land at the odd places.
  const parts = text.split(/(ch\d+:speaker_\d+)/);
  return <>{parts.map((part, index) => (index % 2 ? <VoiceName key={index} voice={part} names={names} /> : part))}</>;
}

/** A voice's name: the one given in "Who is who", or "You" / "Speaker N". */
export function useSpeaker(names: Record<string, string>) {
  const { t } = useTranslation();
  return (voice: string) => {
    if (names[voice]) return names[voice];
    if (voice === ME) return t("meetings.detail.me");
    const n = voiceNumber(voice);
    return n ? t("meetings.detail.speaker", { n }) : voice;
  };
}

const MAX_PICKED = 80;

/** Who spoke, when, and what they said. */
export function Transcript(props: {
  lines: Line[] | null | undefined;
  names: Record<string, string>;
  scroller: RefObject<HTMLElement | null>;
  /** Moves the player to a line, as Meeting Transcriber's lines do. */
  onSeek?: (ms: number) => void;
  /** Where the audio plays now: that line is marked. */
  nowMs?: number | null;
  /** Words selected in it can be corrected ("Correct…"); `onCorrected` reads the meeting again. */
  correct?: { meeting: PastMeeting; onCorrected: () => void };
}) {
  const { t } = useTranslation();
  const { lines, scroller, correct } = props;
  const section = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState("");
  const [correcting, setCorrecting] = useState<string | null>(null);
  // Collapsed until asked for: the summary comes first.
  const [open, setOpen] = useState(false);
  const { nowMs } = props;
  const playing =
    lines && nowMs != null ? lines.reduce((at, line, index) => (line.ms <= nowMs ? index : at), -1) : -1;
  // A few words of one line, selected with the mouse or the keyboard.
  const pick = () => {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    const inside = !!selection?.anchorNode && !!section.current?.contains(selection.anchorNode);
    setPicked(inside && text.length <= MAX_PICKED && !text.includes("\n") ? text : "");
  };

  return (
    <section
      ref={section}
      id="meeting-transcript"
      className="meetings-card meetings-transcript"
      onMouseUp={pick}
      onKeyUp={pick}
    >
      <div className="meetings-transcript-head">
        <h2>
          <button className="meetings-transcript-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
            <span>
              {t("meetings.detail.transcript")}
              {lines && <span className="meetings-count">{` · ${t("meetings.detail.lines", { count: lines.length })}`}</span>}
            </span>
            <span className="meetings-data">{t(open ? "meetings.detail.hide" : "meetings.detail.show")}</span>
            <span aria-hidden dangerouslySetInnerHTML={{ __html: open ? collapseIcon : expandIcon }} />
          </button>
        </h2>
        {open && correct && picked && correcting === null && (
          <button className="meetings-button" onClick={() => setCorrecting(picked)}>
            {t("meetings.correct.open", { words: picked })}
          </button>
        )}
      </div>
      {open && props.onSeek && lines && <p className="meetings-data">{t("meetings.detail.tapTime")}</p>}
      {correct && correcting !== null && (
        <CorrectWord
          meeting={correct.meeting}
          wrong={correcting}
          onDone={(saved) => {
            setCorrecting(null);
            setPicked("");
            if (saved) correct.onCorrected();
          }}
        />
      )}
      {lines === undefined && <Skeleton shape="lines" count={6} />}

      {lines === null && <p className="view-message">{t("meetings.detail.noTranscript")}</p>}
      {open && lines && (
        <VirtualRows
          count={lines.length}
          scroller={scroller}
          estimate={64}
          label={t("meetings.detail.transcript")}
          row={(index) => {
            const line = lines[index];
            return (
              <div className={index === playing ? "meetings-line playing" : "meetings-line"}>
                <p className="meetings-data">
                  <span>
                    <VoiceName voice={line.speaker} names={props.names} />
                  </span>
                  {line.at &&
                    (props.onSeek ? (
                      <button
                        className="meetings-time-chip"
                        aria-label={t("meetings.detail.goTo", { at: line.at })}
                        onClick={() => props.onSeek?.(line.ms)}
                      >
                        <span className="meetings-play-mark" aria-hidden />
                        {line.at}
                      </button>
                    ) : (
                      <span>{line.at}</span>
                    ))}
                  {line.doubtful && <span className="meetings-doubt">{t("meetings.detail.doubtful")}</span>}
                </p>
                <p className="meetings-said">{line.text}</p>
              </div>
            );
          }}
        />
      )}
    </section>
  );
}
