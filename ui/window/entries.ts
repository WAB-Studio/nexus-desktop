import { lazy, type ComponentType } from "react";
import { Home } from "../home/Home";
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
  /** At the sidebar's foot, under the apps. */
  foot?: boolean;
}

// The native views, in order: the first is the window's default; each adds one line.
export const nativeEntries: NativeEntry[] = [
  { id: "home", label: "window.home.title", View: Home },
  { id: "inbox", label: "inbox.title", View: Inbox },
  { id: "history", label: "window.history", View: History },
  { id: "sync", label: "window.sync.title", View: Sync },
  { id: "settings", label: "window.settings", View: Settings, foot: true },
];

// The views of modules whose view is `native`, by module id.
export const moduleViews: Record<string, ComponentType> = {
  meetings: MeetingsView,
};

/** Native views that stay mounted once opened, hidden while another entry shows; their code loads with the first
 * opening. */
export const keptViews: Record<string, ComponentType<{ shown: boolean }>> = {
  studyaid: lazy(() => import("../studyaid/StudyAidView")),
};
