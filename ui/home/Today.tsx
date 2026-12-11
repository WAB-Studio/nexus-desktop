import { useTranslation } from "react-i18next";
import stop from "@fluentui/svg-icons/icons/stop_20_filled.svg?raw";
import { stopMeeting } from "../api/meetings";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { clock, elapsed, isRecording, useClock, useMeetingName, useNow } from "../meetings/live";
import { logoFor } from "../window/icons";

/** Today's live state: a meeting that records now, with its time and Stop (RF-28). Nothing records, no card. */
export function Today() {
  const { t } = useTranslation();
  const name = useMeetingName();
  const recording = useNow().filter(isRecording);
  const now = useClock(recording.length > 0);
  if (recording.length === 0) return null;
  return (
    <section className="panel home-today" aria-labelledby="home-today">
      <h2 id="home-today">{t("window.home.today")}</h2>
      {recording.map((meeting) => {
        const stage = meeting.stage as Extract<typeof meeting.stage, { kind: "recording" }>;
        const app = name(meeting);
        return (
          <div key={meeting.id} className="home-figure">
            <img className="logo home-logo" src={logoFor("meetings")} alt="" />
            <div className="item-text">
              <div className="item-meta">
                {t(stage.paused ? "meetings.status.paused" : "window.home.recordingNow")}
                {app && ` · ${app}`}
              </div>
              <div className="home-figure-value mono">{clock(elapsed(stage, now))}</div>
            </div>
            <StopButton id={meeting.id} />
          </div>
        );
      })}
    </section>
  );
}

function StopButton({ id }: { id: string }) {
  const { t } = useTranslation();
  const stopping = useAction(() => stopMeeting(id));
  return (
    <Button
      className="button button-icon home-stop"
      aria-label={t("window.home.stop")}
      title={t("window.home.stop")}
      pending={stopping.pending}
      onClick={() => void stopping.run()}
    >
      {!stopping.pending && <span aria-hidden dangerouslySetInnerHTML={{ __html: stop }} />}
    </Button>
  );
}

