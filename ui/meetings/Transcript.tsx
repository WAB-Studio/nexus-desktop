import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { meetingTranscript, type PastMeeting } from "../api/meetings";
import { CorrectWord } from "./CorrectWord";
import { toLines, type Line } from "./entries";
import { VirtualRows } from "./VirtualRows";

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
  /** Words selected in it can be corrected ("Correct…"); `onCorrected` reads the meeting again. */
  correct?: { meeting: PastMeeting; onCorrected: () => void };
}) {
  const { t } = useTranslation();
  const { lines, scroller, correct } = props;
  const speaker = useSpeaker(props.names);
  const section = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState("");
  const [correcting, setCorrecting] = useState<string | null>(null);
  // A few words of one line, selected with the mouse or the keyboard.
  const pick = () => {
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    const inside = !!selection?.anchorNode && !!section.current?.contains(selection.anchorNode);
    setPicked(inside && text.length <= MAX_PICKED && !text.includes("\n") ? text : "");
  };

  return (
    <section ref={section} className="meetings-card meetings-transcript" onMouseUp={pick} onKeyUp={pick}>
      <div className="meetings-transcript-head">
        <h2>{t("meetings.detail.transcript")}</h2>
        {correct && picked && correcting === null && (
          <button className="meetings-button" onClick={() => setCorrecting(picked)}>
            {t("meetings.correct.open", { words: picked })}
          </button>
        )}
      </div>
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
      {lines === undefined && <p className="view-message">{t("meetings.detail.transcriptLoading")}</p>}
      {lines === null && <p className="view-message">{t("meetings.detail.noTranscript")}</p>}
      {lines && (
        <VirtualRows
          count={lines.length}
          scroller={scroller}
          estimate={64}
          label={t("meetings.detail.transcript")}
          row={(index) => {
            const line = lines[index];
            return (
              <div className="meetings-line">
                <p className="meetings-data">
                  <span className={line.speaker === ME ? "meetings-me" : undefined}>{speaker(line.speaker)}</span>
                  {line.at &&
                    (props.onSeek ? (
                      <button
                        className="meetings-time meetings-time-link"
                        aria-label={t("meetings.detail.goTo", { at: line.at })}
                        onClick={() => props.onSeek?.(line.ms)}
                      >
                        {line.at}
                      </button>
                    ) : (
                      <span className="meetings-time">{line.at}</span>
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
