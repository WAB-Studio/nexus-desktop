import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { findMeetings, MARK_END, MARK_START, type SearchMatch } from "../api/meetingsSettings";
import { clock, isoStamp } from "./live";
import "./settings/pages.css";

/** Typing waits this long before searching. */
const PAUSE_MS = 250;

/** The meetings whose texts match `query` (full-text, in the core); `null` while there is no query. */
export function useFound(query: string): SearchMatch[] | null {
  const [found, setFound] = useState<SearchMatch[] | null>(null);
  useEffect(() => {
    if (!query.trim()) {
      setFound(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      findMeetings(query).then(
        (list) => current && setFound(list),
        () => current && setFound([]),
      );
    }, PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  return found;
}

/** A hit's text with its matched words highlighted. */
function Marked({ text }: { text: string }) {
  return text.split(MARK_START).map((part, i) => {
    const [marked, rest] = part.includes(MARK_END) ? part.split(MARK_END) : [null, part];
    return (
      <Fragment key={i}>
        {marked !== null && <mark>{marked}</mark>}
        {rest}
      </Fragment>
    );
  });
}

/** Search results, as Meeting Transcriber shows them: each meeting with where the words were found; a hit
 * opens the meeting at that moment. */
export function Found({ found, onOpen }: { found: SearchMatch[]; onOpen: (id: string, atMs?: number) => void }) {
  const { t } = useTranslation();
  return (
    <ul className="meetings-settings-list meetings-found" aria-label={t("meetingsSettings.search.results")}>
      {found.map((match) => (
        // The whole card opens the meeting, as a list row does; its title and hits stay the keyboard's way in (R3-10).
        <li
          key={match.id}
          className="meetings-card meetings-found-card"
          onClick={(event) => {
            if (!(event.target as HTMLElement).closest("button")) onOpen(match.id);
          }}
        >
          <button className="meetings-text-button" onClick={() => onOpen(match.id)}>
            <span className="meetings-title">{match.title || t("meetingsSettings.untitled")}</span>
          </button>
          <span className="meetings-data">
            {" "}
            {[isoStamp(match.started_at_ms), match.archived && t("meetings.list.isArchived")].filter(Boolean).join(" · ")}
          </span>
          <ul className="meetings-settings-list">
            {match.hits.map((hit, i) => (
              <li key={i}>
                <button
                  className="meetings-text-button meetings-said"
                  onClick={() => onOpen(match.id, hit.at_ms ?? undefined)}
                >
                  <span className="meetings-data">
                    {t(`meetingsSettings.search.in.${hit.found}`)}
                    {hit.at_ms !== null && ` · ${clock(hit.at_ms)}`}
                  </span>{" "}
                  <Marked text={hit.text} />
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** Opened from a search hit said at `atMs`: play from there. */
export function FoundAt({ atMs, onPlay }: { atMs: number; onPlay?: () => void }) {
  const { t } = useTranslation();
  return (
    <p className="meetings-card calm settings-row" role="status">
      <span>{t("meetingsSettings.search.openedAt", { at: clock(atMs) })}</span>
      {onPlay && (
        <button className="meetings-button primary" onClick={onPlay}>
          {t("meetingsSettings.search.playFrom")}
        </button>
      )}
    </p>
  );
}
