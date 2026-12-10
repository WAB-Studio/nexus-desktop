import { useMemo, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { answerMeetingPrompt, type MeetingApp, type PastMeeting } from "../api/meetings";
import { allTags, matches, toggleTag, type Entry } from "./entries";
import { VirtualRows } from "./VirtualRows";

interface Props {
  list: Entry[];
  past: PastMeeting[];
  loading: boolean;
  failed: boolean;
  scroller: RefObject<HTMLElement | null>;
  onOpen: (id: string) => void;
}

/** Every meeting, processing ones first, with search and #tag filter; the whole card opens it. */
export function MeetingList({ list, past, loading, failed, scroller, onOpen }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const appName = (app: MeetingApp) => t(`meetings.apps.${app}`);
  const shown = list.filter((entry) => matches(entry, query, appName));
  const tags = useMemo(() => allTags(past), [past]);
  const chosen = query.toLowerCase().split(/\s+/);

  return (
    <section className="meetings-list" aria-label={t("meetings.view.list")}>
      <header className="meetings-list-head">
        <h2>{t("meetings.view.list")}</h2>
        <input
          type="search"
          className="meetings-search"
          placeholder={t("meetings.view.search")}
          aria-label={t("meetings.view.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </header>
      {tags.length > 0 && (
        <div className="meetings-tags" role="group" aria-label={t("meetings.view.tags")}>
          {tags.map((tag) => (
            <button
              key={tag}
              className="meetings-tag"
              aria-pressed={chosen.includes(`#${tag.toLowerCase()}`)}
              onClick={() => setQuery((q) => toggleTag(q, tag))}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}
      {failed && <p className="view-message">{t("meetings.view.loadFailed")}</p>}
      {!loading && !failed && list.length === 0 && <p className="view-message">{t("meetings.view.empty")}</p>}
      {list.length > 0 && shown.length === 0 && <p className="view-message">{t("meetings.view.noMatch")}</p>}
      <VirtualRows
        count={shown.length}
        scroller={scroller}
        estimate={76}
        label={t("meetings.view.list")}
        row={(index) => <Row entry={shown[index]} onOpen={onOpen} />}
      />
    </section>
  );
}

function Row({ entry, onOpen }: { entry: Entry; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const facts = useFacts();
  const { meeting } = entry;
  const title = meeting.title || t(`meetings.apps.${meeting.app}`);

  // Cut short: answered here, nothing to open yet.
  if (entry.kind === "current" && entry.meeting.stage.kind === "interrupted")
    return (
      <article className="meetings-card meetings-row attention">
        <span className="meetings-row-text">
          <span className="meetings-title">{title}</span>
          <span className="meetings-data">{facts(entry)}</span>
          <span className="meetings-status attention">{t("meetings.question.recover")}</span>
        </span>
        <span className="meetings-actions">
          <button className="meetings-button" onClick={() => answerMeetingPrompt(meeting.id, "discard")}>
            {t("meetings.answer.discard")}
          </button>
          <button className="meetings-button primary" onClick={() => answerMeetingPrompt(meeting.id, "keep")}>
            {t("meetings.answer.keep")}
          </button>
        </span>
      </article>
    );

  const status = entry.kind === "current" && entry.meeting.stage.kind === "processing" ? entry.meeting.stage.step : null;
  return (
    <button className={`meetings-card meetings-row${status ? ` ${tone(status)}` : ""}`} onClick={() => onOpen(entry.id)}>
      <span className="meetings-row-text">
        <span className="meetings-title">{title}</span>
        <span className="meetings-data">{facts(entry)}</span>
        {status && <span className={`meetings-status ${tone(status)}`}>{t(`meetings.step.${status}`)}</span>}
        {entry.kind === "past" && entry.meeting.tags.length > 0 && (
          <span className="meetings-row-tags">{entry.meeting.tags.map((tag) => `#${tag}`).join("  ")}</span>
        )}
      </span>
    </button>
  );
}

/** How a processing step reads: working (accent), waiting on the person, or failed. */
export const tone = (step: string) =>
  step === "failed" || step === "deepgram_key" ? "attention" : step === "server" ? "waiting" : "working";

/** "9 Dec 2026, 10:30 · 45 min · Zoom · server": the data line under a meeting's title. */
export function useFacts() {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (entry: Entry) => {
    const app = t(`meetings.apps.${entry.meeting.app}`);
    if (entry.kind === "current") {
      const { stage } = entry.meeting;
      const at = stage.kind === "interrupted" ? stage.started_at_ms : stage.kind === "processing" && stage.ended_at_ms;
      return [at ? date.format(at) : null, app].filter(Boolean).join(" · ");
    }
    const m = entry.meeting;
    const minutes = m.ended_at_ms && Math.max(1, Math.round((m.ended_at_ms - m.started_at_ms) / 60_000));
    return [
      date.format(m.started_at_ms),
      minutes ? t("meetings.view.duration", { minutes }) : null,
      app,
      m.server,
    ]
      .filter(Boolean)
      .join(" · ");
  };
}
