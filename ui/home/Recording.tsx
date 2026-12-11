import { useTranslation } from "react-i18next";
import stop from "@fluentui/svg-icons/icons/stop_20_filled.svg?raw";
import { stopMeeting } from "../api/meetings";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { clock, elapsed, isRecording, useClock, useMeetingName, useNow } from "../meetings/live";
import { logoFor } from "../window/icons";
import { Icon } from "../common/Icon";

/** The meetings that record now, each a row with its time and Stop (RF-28). Nothing records, no card. */
export function Recording() {
  const { t } = useTranslation();
  const name = useMeetingName();
  const recording = useNow().filter(isRecording);
  const now = useClock(recording.length > 0);
  if (recording.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="home-recording">
      <div className="panel-header">
        <h2 id="home-recording">{t("window.home.recording")}</h2>
      </div>
      {recording.map((meeting) => {
        const stage = meeting.stage as Extract<typeof meeting.stage, { kind: "recording" }>;
        const status = t(stage.paused ? "meetings.status.paused" : "window.home.recordingNow");
        return (
          <div key={meeting.id} className="item">
            <img className="logo home-logo" src={logoFor("meetings")} alt="" />
            <div className="item-text">
              <div className="item-title">{name(meeting) ?? status}</div>
              <div className="item-meta">{status}</div>
            </div>
            <span className="mono">{clock(elapsed(stage, now))}</span>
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
      className="button button-small button-icon button-danger"
      aria-label={t("window.home.stop")}
      title={t("window.home.stop")}
      pending={stopping.pending}
      onClick={() => void stopping.run()}
    >
      {!stopping.pending && <Icon svg={stop} />}
    </Button>
  );
}
