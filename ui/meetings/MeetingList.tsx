import archiveIcon from "@fluentui/svg-icons/icons/archive_20_regular.svg?raw";
import collapseIcon from "@fluentui/svg-icons/icons/chevron_up_20_regular.svg?raw";
import expandIcon from "@fluentui/svg-icons/icons/chevron_down_20_regular.svg?raw";
import searchIcon from "@fluentui/svg-icons/icons/search_20_regular.svg?raw";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import {
  answerMeetingPrompt,
  retryMeeting,
  type DeepgramTrouble,
  type MeetingApp,
  type PastMeeting,
} from "../api/meetings";
import { meetingLabels, type LabelNode } from "../api/meetingDirectory";
import { allTags, crumb, isNamed, isUnder, matches, plainWords, startOf, titleOf, toggleTag, type Entry } from "./entries";
import { Found, useFound } from "./Found";
import "./MeetingList.css";
import { Picker } from "./Picker";
import { clock, isoStamp } from "./live";
import { VirtualRows } from "./VirtualRows";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Skeleton } from "../common/Skeleton";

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

/** Every meeting, processing ones first, in one card; above it the search (words and #tags) and the label filter. */
export function MeetingList({ list, past, loading, failed, scroller, onOpen, onSearching }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [showTags, setShowTags] = useState(false);
  // The label filter: a place in the labels tree, its meetings and the ones under it.
  const [label, setLabel] = useState("");
  const [tree, setTree] = useState<LabelNode[]>([]);
  // "Show all": the list takes the window; "Show less" gives the record card back.
  const [whole, setWhole] = useState(false);
  // Archived meetings are hidden; here they can be shown, to open one and unarchive it.
  const [archived, setArchived] = useState(false);
  const searching = query.trim() !== "" || label !== "";
  // Searching or shown whole, the list gets the window (R5-19, R6-15); its search closes with it.
  useEffect(() => onSearching(searching || whole), [searching, whole]);
  useEffect(() => () => onSearching(false), []);
  const appName = (app: MeetingApp) => t(`meetings.apps.${app}`);
  const kept = (entry: Entry) => matches(entry, query, appName) && (!label || isUnder(entry, label));
  // With words typed, past meetings come from the full-text search; the ones still processing match by name.
  // `#tags` and the label filter narrow both.
  const searched = useFound(plainWords(query));
  const narrowed = label !== "" || query.includes("#");
  const found = narrowed
    ? (searched?.filter((match) => list.some((entry) => entry.id === match.id && kept(entry))) ?? null)
    : searched;
  const shown = list.filter(
    (entry) => (found === null ? archived || !isArchived(entry) : entry.kind === "current") && kept(entry),
  );
  const loadTree = () => meetingLabels().then(setTree, () => {});
  useEffect(() => void loadTree(), []);
  const tags = useMemo(() => allTags(past), [past]);
  const chosen = query.toLowerCase().split(/\s+/);
  // The word being typed narrows the tag chips; chosen tags always stay (R3-10).
  const typing = (chosen.at(-1) ?? "").replace(/^#/, "");
  const offered = tags.filter((tag) => chosen.includes(`#${tag.toLowerCase()}`) || tag.toLowerCase().includes(typing));

  return (
    <>
      <div className="meetings-toolbar">
        <label className="meetings-find">
          <span aria-hidden dangerouslySetInnerHTML={{ __html: searchIcon }} />
          <input
            type="search"
            placeholder={t("meetings.view.search")}
            aria-label={t("meetings.view.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {tree.length > 0 && (
          <Picker
            label={t("meetings.list.labelFilter")}
            value={label}
            choices={[
              { value: "", label: t("meetings.list.anyLabel") },
              ...tree.map((node) => ({ value: node.path, label: crumb(node.path) })),
            ]}
            onOpen={loadTree}
            onChange={setLabel}
          />
        )}
        {tags.length > 0 && (
          <button className="meetings-tool" aria-expanded={showTags} onClick={() => setShowTags(!showTags)}>
            {t("meetings.list.tagsButton")}
            <span aria-hidden dangerouslySetInnerHTML={{ __html: showTags ? collapseIcon : expandIcon }} />
          </button>
        )}
        <button
          className="meetings-tool square"
          aria-label={t("meetings.list.archived")}
          title={t("meetings.list.archived")}
          aria-pressed={archived}
          onClick={() => setArchived(!archived)}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: archiveIcon }} />
        </button>
        <button
          className="meetings-tool square"
          aria-label={t(whole ? "meetings.list.showLess" : "meetings.list.showAll")}
          title={t(whole ? "meetings.list.showLess" : "meetings.list.showAll")}
          aria-expanded={whole}
          onClick={() => setWhole(!whole)}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: whole ? expandIcon : collapseIcon }} />
        </button>
      </div>
      {(showTags || query.trim() !== "") && offered.length > 0 && (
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
      <section className="meetings-list" aria-label={t("meetings.view.list")}>
        {loading && !failed && list.length === 0 && <Skeleton count={5} />}

        {failed && (
          <p className="view-message" role="alert">
            {t("meetings.view.loadFailed")}
          </p>
        )}
        {!loading && !failed && list.length === 0 && <p className="view-message">{t("meetings.view.empty")}</p>}
        {shown.length === 0 && (found ? found.length === 0 : list.length > 0) && (
          <p className="view-message">
            {/* Nothing typed: every meeting is archived, not unmatched (R3-10). */}
            {t(found === null && !searching ? "meetings.view.allArchived" : "meetings.view.noMatch")}
          </p>
        )}
        <VirtualRows
          count={shown.length}
          scroller={scroller}
          estimate={72}
          label={t("meetings.view.list")}
          row={(index) => <Row entry={shown[index]} onOpen={onOpen} />}
        />
        {found && found.length > 0 && <Found found={found} onOpen={onOpen} />}
      </section>
    </>
  );
}

/** The day and short month a meeting started, in the UI's language: `09` over `dic`. */
function DateBlock({ entry }: { entry: Entry }) {
  const { i18n } = useTranslation();
  const start = startOf(entry);
  if (!start) return <span className="meetings-date" aria-hidden />;
  const month = new Intl.DateTimeFormat(i18n.language, { month: "short" }).format(start).replace(".", "");
  return (
    <span className="meetings-date">
      <span className="meetings-day">{String(new Date(start).getDate()).padStart(2, "0")}</span>
      <span className="meetings-month">{month}</span>
    </span>
  );
}

export function Row({ entry, onOpen }: { entry: Entry; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const { meeting } = entry;
  const title = titleOf(entry, t);
  const titleClass = isNamed(entry) ? "meetings-title" : "meetings-title unnamed";
  const status = useStatus();
  const meta = [t(`meetings.apps.${meeting.app}`), when(entry)].filter(Boolean).join(" · ");
  const [error, setError] = useState<string | null>(null);
  // One answer or retry at a time; `doing` says which button spins.
  const [doing, setDoing] = useState<string | null>(null);
  const action = useAction(async (name: string, call: () => Promise<void>) => {
    setError(null);
    setDoing(name);
    await call().catch((e) => setError(errorCode(e)));
    setDoing(null);
  });
  const act = (name: string, call: () => Promise<void>) => void action.run(name, call);
  const answer = (choice: "keep" | "discard") => act(choice, () => answerMeetingPrompt(meeting.id, choice));
  const failure = error && (
    <span className="meetings-data" role="alert">
      {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
    </span>
  );

  // Cut short: answered here, nothing to open yet.
  if (entry.kind === "current" && entry.meeting.stage.kind === "interrupted")
    return (
      <article className="meetings-row">
        <DateBlock entry={entry} />
        <span className="meetings-row-text">
          <span className={titleClass}>{title}</span>
          <span className="meetings-data">{meta}</span>
          {failure}
        </span>
        <span className="meetings-chip-state attention">{t("meetings.question.recover")}</span>
        <span className="meetings-actions">
          <Button className="meetings-button" disabled={action.pending} pending={doing === "discard"} onClick={() => answer("discard")}>
            {t("meetings.answer.discard")}
          </Button>
          <Button className="meetings-button primary" disabled={action.pending} pending={doing === "keep"} onClick={() => answer("keep")}>
            {t("meetings.answer.keep")}
          </Button>
        </span>
      </article>
    );

  const [text, tone] = status(entry);
  const chip = entry.kind === "past" && entry.meeting.summarised && !isArchived(entry) ? "done" : tone;
  // Failed: Retry right in the row, beside what opens it.
  if (entry.kind === "current" && entry.meeting.stage.kind === "processing" && entry.meeting.stage.step === "failed")
    return (
      <article className="meetings-row">
        <button className="meetings-row-open" onClick={() => onOpen(entry.id)}>
          <DateBlock entry={entry} />
          <span className="meetings-row-text">
            <span className={titleClass}>{title}</span>
            <span className="meetings-data">{meta}</span>
            {failure}
          </span>
        </button>
        <span className={`meetings-chip-state ${chip}`}>{text}</span>
        <Button className="meetings-button" pending={action.pending} onClick={() => act("retry", () => retryMeeting(meeting.id))}>
          {t("meetings.detail.retry")}
        </Button>
      </article>
    );
  return (
    <button className="meetings-row" onClick={() => onOpen(entry.id)}>
      <DateBlock entry={entry} />
      <span className="meetings-row-text">
        <span className={titleClass}>{title}</span>
        <span className="meetings-data">{meta}</span>
      </span>
      {entry.kind === "past" && <Classes meeting={entry.meeting} />}
      <span className={`meetings-chip-state ${chip}`}>{text}</span>
    </button>
  );
}

const isArchived = (entry: Entry) => entry.kind === "past" && entry.meeting.archived;
/** A row's classification: its label as a breadcrumb (`techsed › corresur`), then its tags as small `#Demo` chips. */
function Classes({ meeting }: { meeting: PastMeeting }) {
  const { t } = useTranslation();
  if (meeting.labels.length === 0 && meeting.types.length === 0) return null;
  return (
    <span className="meetings-row-classes">
      {meeting.labels.map((path) => (
        <span key={path} className="meetings-row-label" title={t("meetings.labels.label")}>
          {crumb(path)}
        </span>
      ))}
      {meeting.types.map((type) => (
        <span key={type} className="meetings-row-tag">
          #{type}
        </span>
      ))}
    </span>
  );
}

/** How a processing step reads: working (accent), waiting, waiting on the person's decision, or failed. */
export const tone = (step: string) => {
  if (step === "failed") return "attention";
  if (step === "deepgram_key" || step === "approval") return "decision";
  return ["server", "paused", "unreachable", "queued"].includes(step) ? "waiting" : "working";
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
