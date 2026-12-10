import { useEffect, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { meetingTranscript } from "../api/meetings";
import { parseTranscript, type Line } from "./entries";
import { VirtualRows } from "./VirtualRows";

/** The local transcript (RF-32), read when the meeting opens: who spoke, when, and what they said. */
export function Transcript({ id, scroller }: { id: string; scroller: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation();
  // `undefined` while it loads; `null` when there is none on this PC.
  const [lines, setLines] = useState<Line[] | null | undefined>(undefined);

  useEffect(() => {
    setLines(undefined);
    meetingTranscript(id).then(
      (text) => setLines(text ? parseTranscript(text) : null),
      () => setLines(null),
    );
  }, [id]);

  const speaker = (name: string) => {
    if (name === "me") return t("meetings.detail.me");
    const voice = name.match(/^speaker (\d+)$/);
    return voice ? t("meetings.detail.speaker", { n: voice[1] }) : name;
  };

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
