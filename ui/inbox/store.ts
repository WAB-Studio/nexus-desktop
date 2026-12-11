// The Inbox's pending deliveries, shared by the views that show them (the sidebar's count, the home's preview, the
// Inbox itself): one read updates them all, and one `inbox-changed` listener serves every view.
import { useEffect, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { errorCode } from "../api/errors";
import { keep, kept } from "../common/kept";
import { listInbox, onInboxChanged, type InboxItem } from "../api/inbox";

export interface InboxState {
  /** `null` until the first read answers; after F5, the last list shown until the new read answers. */
  items: InboxItem[] | null;
  /** Why the last read failed; cleared by the next one that works. */
  error: string | null;
}

// Read on first use, not on import: the kept list arrives from the core just before the window's first render.
let state: InboxState | undefined;
const current = () => (state ??= { items: kept<InboxItem[]>("inbox"), error: null });
const listeners = new Set<(state: InboxState) => void>();
let stop: Promise<UnlistenFn> | null = null;

const publish = (next: InboxState) => {
  state = next;
  listeners.forEach((listener) => listener(next));
};

/** Reads HomeFund's Inbox again and tells every view. */
export const reloadInbox = (): Promise<void> =>
  listInbox().then(
    (items) => {
      keep("inbox", items ?? []);
      publish({ items: items ?? [], error: null });
    },
    (error) => publish({ ...current(), error: errorCode(error) }),
  );

export function useInbox(): InboxState {
  const [now, setNow] = useState(current);
  useEffect(() => {
    if (listeners.size === 0) stop = onInboxChanged(reloadInbox);
    listeners.add(setNow);
    reloadInbox();
    return () => {
      listeners.delete(setNow);
      if (listeners.size === 0) stop?.then((unlisten) => unlisten());
    };
  }, []);
  return now;
}
