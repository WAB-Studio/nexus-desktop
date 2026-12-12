// The full window's embedded websites: each one is a separate webview laid over the content area (RF-08).
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";

/** Physical pixels of the window: CSS pixels times `devicePixelRatio`, which follows the window's zoom too. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `focus` moves the keyboard into the website. `null` while its first page loads, else whether it loaded. */
export const showWebView = (module: string, bounds: Bounds, focus: boolean) =>
  invoke<boolean | null>("show_web_view", { module, bounds, focus });

/** A website finished loading a page (`main_window::WEB_LOADED`). */
export const onWebLoaded = (handler: (module: string, ok: boolean) => void) =>
  listen<{ module: string; ok: boolean }>("web-loaded", (event) => handler(event.payload.module, event.payload.ok));

export const hideWebViews = () => invoke<void>("hide_web_views");

/** RF-63: the module's website zoom, in percent. */
export const webZoom = (module: string) => invoke<number>("web_zoom", { module });

export const resetWebZoom = (module: string) => invoke<void>("reset_web_zoom", { module });

/** A website's zoom changed (`web_zoom::WEB_ZOOM`). */
export const onWebZoom = (handler: (module: string, percent: number) => void) =>
  listen<{ module: string; percent: number }>("web-zoom", (event) =>
    handler(event.payload.module, event.payload.percent),
  );

/** RF-34: the module's second tab (studyAid's manual). `title` is `""` until the page names itself; `front` while it
 * shows instead of the website. */
export interface WebTab {
  title: string;
  front: boolean;
}

/** `null` without a second tab. */
export const webTab = (module: string) => invoke<WebTab | null>("web_tab", { module });

/** `front` shows the second tab, else the website; neither reloads. */
export const chooseWebTab = (module: string, front: boolean) => invoke<void>("choose_web_tab", { module, front });

export const closeWebTab = (module: string) => invoke<void>("close_web_tab", { module });

/** A tab opened, got its title, was chosen, or closed with `null` (`web_tab::WEB_TAB`). */
export const onWebTab = (handler: (module: string, tab: WebTab | null) => void) =>
  listen<{ module: string; tab: WebTab | null }>("web-tab", (event) => handler(event.payload.module, event.payload.tab));

/** F6 inside a website: the core gave the keyboard back to this webview (`main_window::FOCUS_SIDEBAR`). */
export const onFocusSidebar = (handler: () => void) => listen("focus-sidebar", handler);

/** Ctrl+B inside a website (`main_window::TOGGLE_SIDEBAR`). */
export const onToggleSidebar = (handler: () => void) => listen("toggle-sidebar", handler);

/** The core asks the window to show a view: a sidebar entry's id (`main_window::NAVIGATE`). */
export const onNavigateTo = (handler: (view: string) => void) =>
  listen<string>("navigate", (event) => handler(event.payload));
