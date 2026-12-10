import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import { setMeetingTypes } from "../api/meetingDirectory";

/** A meeting's labels and types as chips in its header: a chip opens its page (R5-15), its × removes it, and
 * "+ label" opens the labels dialog. */
export function LabelChips(props: {
  meeting: PastMeeting;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  onTag: (tag: string) => void;
  onLabels: () => void;
  onChanged: () => void;
}) {
  const { meeting, run, onTag, onChanged } = props;
  const { t } = useTranslation();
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
            onClick={() => run(chip.remove, onChanged)}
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
