import archiveIcon from "@fluentui/svg-icons/icons/archive_20_regular.svg?raw";
import collapseIcon from "@fluentui/svg-icons/icons/chevron_up_20_regular.svg?raw";
import expandIcon from "@fluentui/svg-icons/icons/chevron_down_20_regular.svg?raw";
import searchIcon from "@fluentui/svg-icons/icons/search_20_regular.svg?raw";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { answerMeetingPrompt, type DeepgramTrouble, type MeetingApp, type PastMeeting } from "../api/meetings";
import { allTags, isNamed, matches, startOf, titleOf, toggleTag, type Entry } from "./entries";
import { Found, useFound } from "./Found";
import { clock, isoStamp } from "./live";
import { VirtualRows } from "./VirtualRows";

interface Props {
  list: Entry[];
  past: PastMeeting[];
  loading: boolean;
  failed: boolean;
  scroller: RefObject<HTMLElement | null>;
  /** `atMs`: opened from a search hit said then. */
  onOpen: (id: string, atMs?: number) => void;
  /** Search open or the list shown whole: the record card gives it the window (R5-19, R6-15). */
  onSearching: (on: boolean) => void;
}

/** Every meeting, processing ones first, as Meeting Transcriber lists them; search (with #tags) opens on demand. */
export function MeetingList({ list, past, loading, failed, scroller, onOpen, onSearching }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  // MT's ⌃ "Show all": the list takes the window; ⌄ "Show less" gives the record card back.
  const [whole, setWhole] = useState(false);
  // MT hides archived meetings; here they can be shown, to open one and unarchive it.
  const [archived, setArchived] = useState(false);
  // Its search closes with it (a meeting opened): the record card comes back.
  useEffect(() => () => onSearching(false), []);
  const appName = (app: MeetingApp) => t(`meetings.apps.${app}`);
  // With words typed, past meetings come from the full-text search; the ones still processing match by name.
  const found = useFound(searching ? query : "");
  const shown = list.filter(
    (entry) => (found === null ? archived || !isArchived(entry) : entry.kind === "current") && matches(entry, query, appName),
  );
  const tags = useMemo(() => allTags(past), [past]);
  const chosen = query.toLowerCase().split(/\s+/);
  // The word being typed narrows the tag chips; chosen tags always stay (R3-10).
  const typing = (chosen.at(-1) ?? "").replace(/^#/, "");
  const offered = tags.filter((tag) => chosen.includes(`#${tag.toLowerCase()}`) || tag.toLowerCase().includes(typing));

  return (
    <section className="meetings-list" aria-label={t("meetings.view.list")}>
      <header className="meetings-list-head">
        <h2>{t("meetings.view.list")}</h2>
        <span className="meetings-list-tools">
          <button
            className="meetings-square"
            aria-label={t("meetings.list.search")}
            aria-pressed={searching}
            onClick={() => {
              setSearching(!searching);
              onSearching(!searching || whole);
              setQuery("");
            }}
          >
            <span aria-hidden dangerouslySetInnerHTML={{ __html: searchIcon }} />
          </button>
          <button
            className="meetings-square"
            aria-label={t("meetings.list.archived")}
            aria-pressed={archived}
            onClick={() => setArchived(!archived)}
          >
            <span aria-hidden dangerouslySetInnerHTML={{ __html: archiveIcon }} />
          </button>
          <button
            className="meetings-square"
            aria-label={t(whole ? "meetings.list.showLess" : "meetings.list.showAll")}
            aria-expanded={whole}
            onClick={() => {
              setWhole(!whole);
              onSearching(!whole || searching);
            }}
          >
            <span aria-hidden dangerouslySetInnerHTML={{ __html: whole ? expandIcon : collapseIcon }} />
          </button>
        </span>
      </header>
      {searching && (
        <>
          <input
            type="search"
            className="meetings-search"
            placeholder={t("meetings.view.search")}
            aria-label={t("meetings.view.search")}
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {offered.length > 0 && (
            <div className="meetings-tags" role="group" aria-label={t("meetings.view.tags")}>
              {offered.map((tag) => (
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
        </>
      )}
      {loading && !failed && list.length === 0 && (
        <p className="view-message" role="status">
          {t("meetings.view.loading")}
        </p>
      )}
      {failed && (
        <p className="view-message" role="alert">
          {t("meetings.view.loadFailed")}
        </p>
      )}
      {!loading && !failed && list.length === 0 && <p className="view-message">{t("meetings.view.empty")}</p>}
      {shown.length === 0 && (found ? found.length === 0 : list.length > 0) && (
        <p className="view-message">
          {/* Nothing typed: every meeting is archived, not unmatched (R3-10). */}
          {t(found === null && !query.trim() ? "meetings.view.allArchived" : "meetings.view.noMatch")}
        </p>
      )}
      <VirtualRows
        count={shown.length}
        scroller={scroller}
        estimate={70}
        label={t("meetings.view.list")}
        row={(index) => <Row entry={shown[index]} onOpen={onOpen} />}
      />
      {found && found.length > 0 && <Found found={found} onOpen={onOpen} />}
    </section>
  );
}

export function Row({ entry, onOpen }: { entry: Entry; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const { meeting } = entry;
  const title = titleOf(entry, t);
  const titleClass = isNamed(entry) ? "meetings-title" : "meetings-title unnamed";
  const status = useStatus();
  const [error, setError] = useState<string | null>(null);
  const answer = (choice: "keep" | "discard") => {
    setError(null);
    answerMeetingPrompt(meeting.id, choice).catch((e) => setError(errorCode(e)));
  };

  // Cut short: answered here, nothing to open yet.
  if (entry.kind === "current" && entry.meeting.stage.kind === "interrupted")
    return (
      <article className="meetings-card meetings-row attention">
        <span className="meetings-row-text">
          <span className={titleClass}>{title}</span>
          <span className="meetings-row-data">
            <span className="meetings-data">{when(entry)}</span>
            <span className="meetings-status attention">{t("meetings.question.recover")}</span>
          </span>
          {error && (
            <span className="meetings-data" role="alert">
              {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
            </span>
          )}
        </span>
        <span className="meetings-actions">
          <button className="meetings-button" onClick={() => answer("discard")}>
            {t("meetings.answer.discard")}
          </button>
          <button className="meetings-button primary" onClick={() => answer("keep")}>
            {t("meetings.answer.keep")}
          </button>
        </span>
      </article>
    );

  const [text, tone] = status(entry);
  const tags = entry.kind === "past" ? tagsOf(entry.meeting) : "";
  return (
    // A meeting that needs the person is tinted, as Meeting Transcriber's cards waiting on a decision.
    <button
      className={`meetings-card meetings-row${tone === "attention" || tone === "decision" ? ` ${tone}` : ""}`}
      onClick={() => onOpen(entry.id)}
    >
      <span className="meetings-row-text">
        <span className={titleClass}>{title}</span>
        <span className="meetings-row-data">
          <span className="meetings-data">{when(entry)}</span>
          <span className={`meetings-status ${tone}`}>{text}</span>
          {tags && <span className="meetings-data">{tags}</span>}
        </span>
      </span>
    </button>
  );
}

const isArchived = (entry: Entry) => entry.kind === "past" && entry.meeting.archived;
/** A row's labels and types: `#techsed › corresur #Demo`. */
const tagsOf = (meeting: PastMeeting) =>
  [...meeting.labels.map((path) => `#${path.split("/").join(" › ")}`), ...meeting.types.map((type) => `#${type}`)].join(" ");

/** How a processing step reads: working (accent), waiting, waiting on the person's decision, or failed. */
export const tone = (step: string) => {
  if (step === "failed") return "attention";
  if (step === "deepgram_key" || step === "approval") return "decision";
  return step === "server" || step === "paused" || step === "unreachable" ? "waiting" : "working";
};

/** Why Deepgram failed, while the meeting waits for a retry or failed. */
export const troubleOf = (stage: { step: string; trouble?: DeepgramTrouble | null }) =>
  stage.step === "failed" || stage.step === "unreachable" ? (stage.trouble ?? null) : null;

/** `2026-12-03 14:01 · 0:22:55`: when it started and how long it was, as far as known. */
export function when(entry: Entry): string {
  const start = startOf(entry);
  const length =
    entry.kind === "past"
      ? entry.meeting.duration_ms
      : entry.meeting.stage.kind === "processing"
        ? entry.meeting.stage.duration_ms
        : null;
  return [start ? isoStamp(start) : null, length ? clock(length) : null].filter(Boolean).join(" · ");
}

/** The short status of a list row: "Summarised", "Processing", "Missing Deepgram key"… and its tone. */
export function useStatus() {
  const { t } = useTranslation();
  return (entry: Entry): [string, string] => {
    if (isArchived(entry)) return [t("meetings.list.isArchived"), "waiting"];
    // A transcript deleted takes its summary with it: say so, not "Summarised" (R4-19).
    if (entry.kind === "past")
      return [
        t(
          entry.meeting.summarised
            ? "meetings.list.summarised"
            : entry.meeting.transcribed
              ? "meetings.list.notSummarised"
              : "meetings.list.transcriptDeleted",
        ),
        "waiting",
      ];
    const { stage } = entry.meeting;
    if (stage.kind === "processing") {
      const trouble = troubleOf(stage);
      return [t(trouble ? `meetings.deepgram.${trouble}.short` : `meetings.list.${stage.step}`), tone(stage.step)];
    }
    if (stage.kind === "recording") return [t("meetings.view.recording"), "waiting"];
    return [t("meetings.list.interrupted"), "attention"];
  };
}
