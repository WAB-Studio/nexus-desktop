import type { ComponentType } from "react";
import { History } from "./History";
import { Queue } from "./Queue";

export interface NativeEntry {
  id: string;
  /** i18n key of its name in the sidebar. */
  label: string;
  View: ComponentType;
}

// The native views under the modules, in order. Inbox (T06) and Settings (T12) add one line each.
export const nativeEntries: NativeEntry[] = [
  { id: "history", label: "window.history", View: History },
  { id: "queue", label: "window.queue", View: Queue },
];
