// What Nexus sends by itself, in the background, reads as one row per batch instead of one per command (RF-09).
import type { TFunction } from "i18next";
import type { HistoryEntry } from "../api/outbox";

/** The commands no one confirmed: Nexus sends them on its own (RF-45's study blocks). */
const BACKGROUND = new Set(["timelog.log_block"]);
/** Sends further apart than this are separate batches. */
const BATCH_GAP_MS = 10 * 60_000;

export type FeedItem = { entry: HistoryEntry } | { batch: HistoryEntry[] };

const kind = ({ command }: HistoryEntry) => `${command.module}.${command.action}`;
// Only what went well is folded: a pending or failed one stays in sight on its own.
const foldable = (entry: HistoryEntry) => entry.status === "sent" && BACKGROUND.has(kind(entry));

/** Newest first in, newest first out: each run of background sends of one kind becomes one batch. */
export function feed(entries: HistoryEntry[]): FeedItem[] {
  const items: FeedItem[] = [];
  for (const entry of entries) {
    const last = items.at(-1);
    if (
      foldable(entry) &&
      last &&
      "batch" in last &&
      kind(last.batch[0]) === kind(entry) &&
      last.batch.at(-1)!.savedAt - entry.savedAt <= BATCH_GAP_MS
    ) {
      last.batch.push(entry);
    } else {
      items.push(foldable(entry) ? { batch: [entry] } : { entry });
    }
  }
  return items.map((item) => ("batch" in item && item.batch.length === 1 ? { entry: item.batch[0] } : item));
}

/** "Se enviaron 25 sesiones de estudio a TimeLog". */
export const batchTitle = (batch: HistoryEntry[], t: TFunction) =>
  t(`${batch[0].command.module}.batch.${batch[0].command.action}`, { count: batch.length });
