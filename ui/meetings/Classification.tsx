import addIcon from "@fluentui/svg-icons/icons/add_16_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import { setMeetingTypes } from "../api/meetingDirectory";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Icon } from "../common/Icon";

/**
 * Meeting Transcriber's "Labels" card in the detail's right column, holding two parts never mixed: the meeting's
 * project, its one place in the labels tree, as a chip whose steps open their pages (R5-15); and its types, `#Demo`
 * chips. Each chip has its ✕; the "+" after them opens the labels dialog.
 */
export function Classification(props: {
  meeting: PastMeeting;
  run: (call: () => Promise<unknown>, then?: () => void) => Promise<unknown>;
  onTag: (path: string) => void;
  onPick: () => void;
  onChanged: () => void;
}) {
  const { meeting, run, onTag, onPick, onChanged } = props;
  const { t } = useTranslation();
  // One chip removed at a time: the next one's list must start from what the last one saved.
  const removing = useAction((call: () => Promise<unknown>) => run(call, onChanged));
  const remove = (text: string, call: () => Promise<unknown>) => (
    <button
      className="meetings-chip-remove"
      aria-label={t("meetings.labels.remove", { label: text })}
      disabled={removing.pending}
      aria-busy={removing.pending || undefined}
      onClick={() => void removing.run(call)}
    >
      <Icon svg={dismissIcon} />
    </button>
  );
  return (
    <section className="meetings-card meetings-classes" aria-labelledby="meeting-labels-title">
      <h2 id="meeting-labels-title" className="meetings-label">
        {t("meetings.detail.labels")}
      </h2>
      <div className="meetings-chips">
        {meeting.labels.map((path) => {
          const steps = path.split("/");
          return (
            <span key={path} className="meetings-chip" title={t("meetings.labels.label")}>
              {steps.map((step, i) => (
                <span key={i} className="meetings-crumb">
                  {i > 0 && <span aria-hidden>›</span>}
                  <button className="meetings-chip-open" onClick={() => onTag(steps.slice(0, i + 1).join("/"))}>
                    {step}
                  </button>
                </span>
              ))}
              {remove(steps.join(" › "), () => setMeetingLabels(meeting.id, meeting.labels.filter((other) => other !== path)))}
            </span>
          );
        })}
        {meeting.types.map((type) => (
          <span key={type} className="meetings-chip">
            #{type}
            {remove(`#${type}`, () => setMeetingTypes(meeting.id, meeting.types.filter((other) => other !== type)))}
          </span>
        ))}
        <Button className="meetings-square" aria-label={t("meetings.labels.add")} title={t("meetings.labels.add")} onClick={onPick}>
          <Icon svg={addIcon} />
        </Button>
      </div>
    </section>
  );
}
