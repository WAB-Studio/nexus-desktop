import { useState } from "react";
import { useTranslation } from "react-i18next";
import { showMeetingSummary, type PastMeeting, type Renoted, type Run } from "../api/meetings";
import { stamp } from "./live";
import "./Detail.css";

interface Props {
  meeting: PastMeeting;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  onChanged: () => void;
}

/** How the meeting was processed, as Meeting Transcriber's card: who transcribed and summarised it, and which of
 * its summaries is shown. */
export function SummaryCard({ meeting, run, onChanged }: Props) {
  const { t } = useTranslation();
  const [renoted, setRenoted] = useState<Renoted | null>(null);
  const by = (done: Run | null) =>
    done ? `${[done.provider, done.model].filter(Boolean).join(" ")} · ${stamp(done.at_ms)}` : t("meetings.detail.notYet");
  const shown = meeting.summaries.find((summary) => summary.shown)?.run ?? "";
  const after = (call: () => Promise<Renoted>) =>
    run(async () => setRenoted(await call()), onChanged);

  return (
    <section className="meetings-card">
      <dl className="meetings-facts">
        <dt>{t("meetings.detail.transcribed")}</dt>
        <dd>{by(meeting.transcribed)}</dd>
        <dt>{t("meetings.detail.summarised")}</dt>
        <dd>{by(meeting.summarised)}</dd>
      </dl>
      {meeting.summaries.length > 1 && (
        <label className="meetings-field">
          <span className="meetings-label">{t("meetings.detail.summaries")}</span>
          <select
            className="meetings-select"
            value={shown}
            onChange={(event) => after(() => showMeetingSummary(meeting.id, event.target.value))}
          >
            {meeting.summaries.map((summary, index) => (
              <option key={summary.run} value={summary.run}>
                {`${stamp(summary.accepted_at_ms)} · ${summary.written_by}`}
                {index === 0 ? ` ${t("meetings.detail.latest")}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {renoted && renoted !== "replaced" && (
        <p className="meetings-data" role="status">
          {t(`meetings.detail.renoted.${renoted}`)}
        </p>
      )}
    </section>
  );
}
