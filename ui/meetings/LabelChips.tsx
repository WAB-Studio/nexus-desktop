import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import { setMeetingTypes } from "../api/meetingDirectory";
import { useAction } from "../common/useAction";

/** A meeting's labels and types as chips in its header: a chip opens its page (R5-15), its × removes it, and
 * "+ label" opens the labels dialog. */
export function LabelChips(props: {
  meeting: PastMeeting;
  run: (call: () => Promise<unknown>, then?: () => void) => Promise<unknown>;
  onTag: (tag: string) => void;
  onLabels: () => void;
  onChanged: () => void;
}) {
  const { meeting, run, onTag, onChanged } = props;
  const { t } = useTranslation();
  // One chip removed at a time: the next one's list must start from what the last one saved.
  const removing = useAction((remove: () => Promise<unknown>) => run(remove, onChanged));
  const chips = [
    ...meeting.labels.map((tag) => ({
      tag,
      text: tag.split("/").join(" › "),
      remove: () => setMeetingLabels(meeting.id, meeting.labels.filter((other) => other !== tag)),
    })),
    ...meeting.types.map((type) => ({
      tag: type,
      text: `#${type}`,
      remove: () => setMeetingTypes(meeting.id, meeting.types.filter((other) => other !== type)),
    })),
  ];
  return (
    <>
      {chips.map((chip) => (
        <span key={chip.text} className="meetings-chip">
          <button className="meetings-chip-open" onClick={() => onTag(chip.tag)}>
            {chip.text}
          </button>
          <button
            className="meetings-chip-remove"
            aria-label={t("meetings.labels.remove", { label: chip.text })}
            disabled={removing.pending}
            aria-busy={removing.pending || undefined}
            onClick={() => void removing.run(chip.remove)}

          >
            <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
          </button>
        </span>
      ))}
      <button className="meetings-chip-add" aria-label={t("meetings.labels.add")} onClick={props.onLabels}>
        {t("meetings.labels.addShort")}
      </button>
    </>
  );
}
