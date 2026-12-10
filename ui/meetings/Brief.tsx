import { useTranslation } from "react-i18next";
import type { MeetingBrief } from "../api/meetings";
import { isoStamp } from "./live";

/** RF-44: what earlier meetings left, read-only, under "Record this meeting?". */
export function Brief({ brief }: { brief: MeetingBrief }) {
  const { t } = useTranslation();
  return (
    <div className="meeting-brief">
      {brief.earlier.length > 0 && (
        <section aria-label={t("meetings.brief.earlier")}>
          <h3>{t("meetings.brief.earlier")}</h3>
          {brief.earlier.map((meeting) => (
            <article key={meeting.id}>
              <p className="meeting-brief-title">
                {meeting.title ?? t("meetings.brief.untitled")}
                <time>{isoStamp(meeting.started_at_ms)}</time>
              </p>
              {meeting.summary && <p className="meeting-brief-text">{meeting.summary}</p>}
            </article>
          ))}
        </section>
      )}
      {brief.pending.length > 0 && (
        <section aria-label={t("meetings.brief.pending")}>
          <h3>{t("meetings.brief.pending")}</h3>
          <ul>
            {brief.pending.map((item, i) => (
              <li key={i}>
                {item.statement}
                {item.owner && ` · ${item.owner}`}
                {item.due_date && ` · ${t("meetings.brief.due", { date: item.due_date })}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {brief.notes.length > 0 && (
        <section aria-label={t("meetings.brief.notes")}>
          <h3>{t("meetings.brief.notes")}</h3>
          <ul>
            {brief.notes.map((note) => (
              <li key={note.title}>
                {note.title}
                {note.excerpt && <span className="meeting-brief-text">{note.excerpt}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
