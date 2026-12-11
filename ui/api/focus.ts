// Focus mode (RF-59). Types mirror `modules/focus/runtime.rs` and `modules/focus/suggestions.rs`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface FocusView {
  on: boolean;
  /** Pieces of a folder path (with a `\`) or executable names. */
  games: string[];
  /** Domains, blocked with their subdomains. */
  sites: string[];
  /** On, but the person's own proxy is set: websites aren't blocked. */
  sitesBlocked: boolean;
}

export interface Suggestion {
  domain: string;
  seconds: number;
  /** A known social, video, streaming, game or news site. */
  distraction: boolean;
}

export const focusState = () => invoke<FocusView>("focus_state");
export const setFocus = (on: boolean) => invoke<void>("set_focus", { on });
export const setFocusLists = (games: string[], sites: string[]) =>
  invoke<void>("set_focus_lists", { games, sites });
/** `null` while TimeLog is off: its events are not read then. */
export const focusSuggestions = () => invoke<Suggestion[] | null>("focus_suggestions");
export const onFocusChanged = (handler: (view: FocusView) => void) =>
  listen<FocusView>("focus-changed", (event) => handler(event.payload));
