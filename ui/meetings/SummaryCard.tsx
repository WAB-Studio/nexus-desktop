import { useTranslation } from "react-i18next";
import type { PastMeeting, Run } from "../api/meetings";
import { isStale } from "./Insights";
import type { Resummary } from "./resummary";
import "./Detail.css";
import { Picker } from "../common/Picker";

/** "10 dic 21:19", in the UI's language. */
const shortStamp = (ms: number, language: string) =>
  new Intl.DateTimeFormat(language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    .format(ms)
    .replace(".", "")
    .replace(",", "");

/** Which summary is shown, as a compact picker of every version, and one line on who transcribed and summarised
 * it. Its actions (summarise again, archive, delete) are in the header's ⋯ menu. */
export function SummaryCard({ meeting, resummary }: { meeting: PastMeeting; resummary: Resummary }) {
  const { t, i18n } = useTranslation();
  // A processed meeting with no transcript had it deleted, and its summary with it (R4-19).
  const by = (done: Run | null) =>
    done
      ? `${[done.provider, done.model].filter(Boolean).join(" ")}, ${shortStamp(done.at_ms, i18n.language)}`
      : t(meeting.transcribed ? "meetings.detail.notYet" : "meetings.detail.deletedWithTranscript");
  const shown = meeting.summaries.find((summary) => summary.shown)?.run ?? "";
  const { working, renoted } = resummary;

  return (
    <section className="meetings-card meetings-summary-card">
      {meeting.summaries.length > 0 && (
        <Picker
          label={t("meetings.detail.summaries")}
          value={shown}
          disabled={working}
          onChange={resummary.show}
          choices={meeting.summaries.map((summary, index) => ({
            value: summary.run,
            label: `${t("meetings.detail.summaryVersion", {
              when: shortStamp(summary.accepted_at_ms, i18n.language),
              by: summary.written_by,
            })}${index === 0 && meeting.summaries.length > 1 ? ` ${t("meetings.detail.latest")}` : ""}`,
          }))}
        />
      )}
      <p className="meetings-facts">
        {t("meetings.detail.transcribed")} {by(meeting.transcribed)} · {t("meetings.detail.summarised")}{" "}
        {by(meeting.summarised)}
      </p>
      {working && (
        <p className="meetings-working" role="status">
          <span className="meetings-spinner" aria-hidden />
          <span className="meetings-status working">{t("meetings.detail.summarising")}</span>
        </p>
      )}
      {meeting.refusal && (
        <p className="meetings-status attention" role="status">
          {t(meeting.refusal.last ? "meetings.detail.lastRefused" : "meetings.detail.refused", {
            why: t(`meetings.refused.${meeting.refusal.condition}`, { defaultValue: t("meetings.refused.other") }),
          })}
        </p>
      )}
      {meeting.mended.length > 0 && (
        <div className="meetings-data">
          <p>{t("meetings.detail.mended")}</p>
          <ul>
            {meeting.mended.map((mend) => (
              <li key={mend.condition}>{t(`meetings.mended.${mend.condition}`, { count: mend.count })}</li>
            ))}
          </ul>
        </div>
      )}
      {isStale(meeting) && (
        <p className="meetings-status attention" role="status">
          {t("meetings.detail.stale")}
        </p>
      )}
      {renoted && renoted !== "replaced" && (
        <p className="meetings-data" role="status">
          {t(`meetings.detail.renoted.${renoted}`)}
        </p>
      )}
    </section>
  );
}
