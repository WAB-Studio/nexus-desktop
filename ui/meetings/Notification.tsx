import closeIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  closeMeetingNotification,
  meetingNotificationsShown,
  onMeetingNotificationsShown,
  pauseMeeting,
  stopMeeting,
  type CurrentMeeting,
} from "../api/meetings";
import { ActionButton } from "../common/Button";
import { CaptionText } from "./CaptionText";
import { useLive } from "./copilot/useLive";
import "./dot.css";
import { clock, elapsed, useCaptions, useClock, useMeetingName } from "./live";
import "./Notification.css";
import { Icon } from "../common/Icon";

export type Recording = CurrentMeeting & { stage: Extract<CurrentMeeting["stage"], { kind: "recording" }> };

/** Lines of captions and questions a notification keeps. */
const LAST = 2;

/** RF-28: the recordings whose notification shows, as the core decides it. */
export function useShown(): string[] {
  const [shown, setShown] = useState<string[]>([]);
  useEffect(() => {
    meetingNotificationsShown().then(setShown, () => {});
    const stop = onMeetingNotificationsShown(setShown);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  return shown;
}

/** RF-28: one recording's notification: its source and time, its last captions (RF-30), what was asked of me
 * (RF-44), and Pause/Stop. */
export function Notification({ meeting }: { meeting: Recording }) {
  const { t } = useTranslation();
  const { id, stage } = meeting;
  const time = useClock(true);
  const source = [useMeetingName()(meeting) ?? t("meetings.status.recording"), stage.server, stage.paused && t("meetings.status.paused")]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className="meeting-prompt meeting-notification" aria-label={source}>
      <header className="meeting-notification-head" aria-live="polite">
        {!stage.paused && <span className="meeting-dot" aria-hidden />}
        <span className="meeting-notification-source">{source}</span>
        <span className="meeting-notification-time">{clock(elapsed(stage, time))}</span>
        <button
          className="meeting-prompt-close"
          aria-label={t("meetings.notification.close")}
          title={t("meetings.notification.close")}
          onClick={() => closeMeetingNotification(id).catch(() => {})}
        >
          <Icon svg={closeIcon} />
        </button>
      </header>
      <Captions id={id} />
      <Questions id={id} />
      <div className="meeting-prompt-actions">
        <ActionButton
          className={stage.paused ? "primary" : undefined}
          action={() => pauseMeeting(id, !stage.paused).catch(() => {})}
        >
          {t(stage.paused ? "meetings.recorder.resume" : "meetings.recorder.pause")}
        </ActionButton>
        <ActionButton className="danger" action={() => stopMeeting(id).catch(() => {})}>
          {t("meetings.stop")}
        </ActionButton>
      </div>
    </section>
  );
}

/** Only while live captions run for it. */
function Captions({ id }: { id: string }) {
  const caption = useCaptions().find((c) => c.id === id);
  if (!caption) return null;
  return (
    <div className="meeting-notification-captions" aria-live="polite">
      <CaptionText caption={{ ...caption, lines: caption.lines.slice(-LAST) }} className="meeting-caption" />
    </div>
  );
}

/** The lines where someone asked me something; the Meetings view plays their chime. */
function Questions({ id }: { id: string }) {
  const { t } = useTranslation();
  const asked = useLive(id, false)?.lines.filter((line) => line.question).slice(-LAST) ?? [];
  if (asked.length === 0) return null;
  return (
    <div className="meeting-notification-questions" aria-label={t("meetingCopilot.asked")}>
      <span className="meeting-notification-label">{t("meetingCopilot.asked")}</span>
      {asked.map((line) => (
        <p key={line.seq} className="meeting-caption">
          {line.text}
        </p>
      ))}
    </div>
  );
}
