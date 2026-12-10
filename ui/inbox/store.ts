// The Inbox's pending deliveries, shared by the views that show them (the sidebar's count, the home's preview, the
// Inbox itself): one read updates them all, and one `inbox-changed` listener serves every view.
import { useEffect, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { errorCode } from "../api/errors";
import { listFollowUps, type FollowUp } from "../api/followUps";
import { listInbox, onInboxChanged, type InboxItem } from "../api/inbox";

export interface InboxState {
  /** `null` until the first read answers. */
  items: InboxItem[] | null;
  /** Why the last read failed; cleared by the next one that works. */
  error: string | null;
  /** The meetings' action items waiting (RF-45): local, so they show even when HomeFund doesn't answer. */
  followUps: FollowUp[];
}

let state: InboxState = { items: null, error: null, followUps: [] };
const listeners = new Set<(state: InboxState) => void>();
let stop: Promise<UnlistenFn> | null = null;

const publish = (next: InboxState) => {
  state = next;
  listeners.forEach((listener) => listener(state));
};

/** Reads HomeFund's Inbox and the meetings' follow-ups again and tells every view. */
export const reloadInbox = async (): Promise<void> => {
  const [items, followUps] = await Promise.allSettled([listInbox(), listFollowUps()]);
  publish({
    items: items.status === "fulfilled" ? (items.value ?? []) : state.items,
    error: items.status === "rejected" ? errorCode(items.reason) : null,
    followUps: followUps.status === "fulfilled" ? (followUps.value ?? []) : state.followUps,
  });
};

export function useInbox(): InboxState {
  const [current, setCurrent] = useState(state);
  useEffect(() => {
    if (listeners.size === 0) stop = onInboxChanged(reloadInbox);
    listeners.add(setCurrent);
    reloadInbox();
    return () => {
      listeners.delete(setCurrent);
      if (listeners.size === 0) stop?.then((unlisten) => unlisten());
    };
  }, []);
  return current;
}
