// The tray menu window (`tray_menu.rs`). Types mirror `tray_menu::TrayMenuView`.
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";

export interface TrayMenuView {
  version: string;
  /** Items the background jobs still wait to send (RF-39). */
  pending: number;
  failing: boolean;
  /** Everything waits for the terms to be accepted (RF-64). */
  paused: boolean;
  /** The bar's shortcut as saved: `Ctrl+Alt+Space`. */
  shortcut: string;
  muted: boolean;
  /** Focus mode is on (RF-59). */
  focus: boolean;
  /** TimeLog's lines (RF-24). */
  lines: string[];
  /** The version of an update to install, and what it waits for: a recording's end, or studyAid's agents'. */
  update: [string, "meeting" | "study" | null] | null;
}

/** `tray::act`'s entries, and `close` to only hide the menu. */
export type TrayAction =
  | "open"
  | "bar"
  | "stop-recording"
  | "settings"
  | "update"
  | "unmute"
  | "mute-hour"
  | "mute-tomorrow"
  | "mute-until-on"
  | "focus"
  | "quit"
  | "close";

export const trayMenu = () => invoke<TrayMenuView>("tray_menu");

export const trayMenuAction = (action: TrayAction) => invoke<void>("tray_menu_action", { action });

export const fitTrayMenu = (height: number) => invoke<void>("fit_tray_menu", { height });

/** The menu was shown again (`tray_menu::SHOWN`). */
export const onTrayMenuShown = (handler: () => void) => listen("tray-menu-shown", handler);
