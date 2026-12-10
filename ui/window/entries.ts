import type { ComponentType } from "react";
import { Inbox } from "../inbox/Inbox";
import { MeetingsView } from "../meetings/MeetingsView";
import { Settings } from "../settings/Settings";
import { History } from "./History";
import { Sync } from "./Sync";

export interface NativeEntry {
  id: string;
  /** i18n key of its name in the sidebar. */
  label: string;
  View: ComponentType;
}

// The native views under the modules, in order; each adds one line.
export const nativeEntries: NativeEntry[] = [
  { id: "inbox", label: "inbox.title", View: Inbox },
  { id: "history", label: "window.history", View: History },
  { id: "sync", label: "window.sync.title", View: Sync },
  { id: "settings", label: "window.settings", View: Settings },
];

// The views of modules whose view is `native`, by module id.
export const moduleViews: Record<string, ComponentType> = {
  meetings: MeetingsView,
};
