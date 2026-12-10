import back from "@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { isUnder, type Entry } from "./entries";
import { Row } from "./MeetingList";

interface Props {
  /** A label's path (`work/nexus`) or a type. */
  tag: string;
  list: Entry[];
  onTag: (tag: string) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
}

/** A label opened, as Meeting Transcriber's label page (R5-15): its path, each step a way up, and its meetings. */
export function LabelPage({ tag, list, onTag, onOpen, onBack }: Props) {
  const { t } = useTranslation();
  const steps = tag.split("/");
  const under = list.filter((entry) => isUnder(entry, tag));
  return (
    <article
      className="meetings-label-page"
      onKeyDown={(event) => event.key === "Escape" && !event.defaultPrevented && onBack()}
    >
      <header className="meetings-detail-head">
        <button className="meetings-icon-button" aria-label={t("meetings.labelPage.back")} onClick={onBack}>
          <span aria-hidden dangerouslySetInnerHTML={{ __html: back }} />
        </button>
        <nav className="meetings-chips" aria-label={t("meetings.labelPage.path")}>
          {steps.map((step, i) =>
            i === steps.length - 1 ? (
              <span key={i} className="meetings-chip" aria-current="page">
                {step}
              </span>
            ) : (
              <button key={i} className="meetings-chip" onClick={() => onTag(steps.slice(0, i + 1).join("/"))}>
                {step}
              </button>
            ),
          )}
        </nav>
      </header>
      <p className="meetings-data">{`${t("meetings.labelPage.meetings")} ${under.length}`}</p>
      {under.length === 0 ? (
        <p className="view-message">{t("meetings.labelPage.empty")}</p>
      ) : (
        <ul className="meetings-label-rows" aria-label={t("meetings.labelPage.meetings")}>
          {under.map((entry) => (
            <li key={entry.id}>
              <Row entry={entry} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
