// The full window's embedded websites: each one is a separate webview laid over the content area (RF-08).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Logical pixels of the window. */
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

/** F6 inside a website: the core gave the keyboard back to this webview (`main_window::FOCUS_SIDEBAR`). */
export const onFocusSidebar = (handler: () => void) => listen("focus-sidebar", handler);

/** Ctrl+B inside a website (`main_window::TOGGLE_SIDEBAR`). */
export const onToggleSidebar = (handler: () => void) => listen("toggle-sidebar", handler);

/** The core asks the window to show a view: a sidebar entry's id (`main_window::NAVIGATE`). */
export const onNavigateTo = (handler: (view: string) => void) =>
  listen<string>("navigate", (event) => handler(event.payload));
