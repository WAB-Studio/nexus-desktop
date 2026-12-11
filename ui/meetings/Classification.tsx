import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import { setMeetingTypes } from "../api/meetingDirectory";
import { useAction } from "../common/useAction";

/**
 * A meeting's classification in its header, in two parts never mixed: its label, its one place in the labels tree,
 * as a breadcrumb whose steps open their pages (R5-15); and its tags (types), flat `#Demo` chips.
 */
export function Classification(props: {
  meeting: PastMeeting;
  run: (call: () => Promise<unknown>, then?: () => void) => Promise<unknown>;
  onTag: (path: string) => void;
  onPick: (part: "label" | "tags") => void;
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
      <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
    </button>
  );
  return (
    <div className="meetings-classes">
      <div className="meetings-class" role="group" aria-label={t("meetings.labels.label")}>
        <span className="meetings-class-name">{t("meetings.labels.label")}</span>
        {meeting.labels.map((path) => {
          const steps = path.split("/");
          return (
            <span key={path} className="meetings-crumbs">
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
        <button className="meetings-chip-add" onClick={() => onPick("label")}>
          {t(meeting.labels.length ? "meetings.labels.change" : "meetings.labels.choose")}
        </button>
      </div>
      <div className="meetings-class" role="group" aria-label={t("meetings.tags.title")}>
        <span className="meetings-class-name">{t("meetings.tags.title")}</span>
        {meeting.types.map((type) => (
          <span key={type} className="meetings-chip">
            #{type}
            {remove(`#${type}`, () => setMeetingTypes(meeting.id, meeting.types.filter((other) => other !== type)))}
          </span>
        ))}
        <button className="meetings-chip-add" aria-label={t("meetings.tags.add")} onClick={() => onPick("tags")}>
          {t("meetings.tags.addShort")}
        </button>
      </div>
    </div>
  );
}
