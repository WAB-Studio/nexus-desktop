import type { ComponentType } from "react";
import { Settings } from "../settings/Settings";
import { History } from "./History";
import { Queue } from "./Queue";

export interface NativeEntry {
  id: string;
  /** i18n key of its name in the sidebar. */
  label: string;
  View: ComponentType;
}

// The native views under the modules, in order. Inbox (T06) adds one line.
export const nativeEntries: NativeEntry[] = [
  { id: "history", label: "window.history", View: History },
  { id: "queue", label: "window.queue", View: Queue },
  { id: "settings", label: "window.settings", View: Settings },
];
