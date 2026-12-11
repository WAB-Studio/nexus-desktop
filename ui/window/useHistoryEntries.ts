import { useEffect, useState } from "react";
import { history, type HistoryEntry } from "../api/outbox";
import { useKept } from "../common/kept";

const REFRESH_MS = 5_000;

/**
 * Everything saved from Nexus, newest first; `null` while the first read runs (after F5, the last read until then). A save sends no event: while a view
 * that shows it is on screen it is read again every few seconds.
 */
export function useHistoryEntries(): { entries: HistoryEntry[] | null; failed: boolean } {
  const [entries, setEntries] = useKept<HistoryEntry[]>("history");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const load = () =>
      history().then(
        (entries) => {
          setEntries(entries ?? []);
          setFailed(false);
        },
        () => setFailed(true),
      );
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
  return { entries, failed };
}
