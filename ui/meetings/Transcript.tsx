import { useEffect, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { meetingTranscript } from "../api/meetings";
import { parseTranscript, type Line } from "./entries";
import { VirtualRows } from "./VirtualRows";

/** The local transcript (RF-32), read when the meeting opens (and again with `reload`); `undefined` while it
 * loads, `null` when there is none on this PC. */
export function useTranscript(id: string, reload = 0): Line[] | null | undefined {
  const [lines, setLines] = useState<Line[] | null | undefined>(undefined);
  useEffect(() => {
    setLines(undefined);
    meetingTranscript(id).then(
      (text) => setLines(text ? parseTranscript(text) : null),
      () => setLines(null),
    );
  }, [id, reload]);
  return lines;
}

/** A voice's name: the one given in "Who is who", or "You" / "Speaker N". */
export function useSpeaker(names: Record<string, string>) {
  const { t } = useTranslation();
  return (voice: string) => {
    if (names[voice]) return names[voice];
    if (voice === "me") return t("meetings.detail.me");
    const n = voice.match(/^speaker (\d+)$/);
    return n ? t("meetings.detail.speaker", { n: n[1] }) : voice;
  };
}

/** Who spoke, when, and what they said. */
export function Transcript(props: {
  lines: Line[] | null | undefined;
  names: Record<string, string>;
  scroller: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const { lines, scroller } = props;
  const speaker = useSpeaker(props.names);

  return (
    <section className="meetings-card meetings-transcript">
      <h2>{t("meetings.detail.transcript")}</h2>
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
                  <span className={line.speaker === "me" ? "meetings-me" : undefined}>{speaker(line.speaker)}</span>
                  {line.at && <span className="meetings-time">{line.at}</span>}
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
