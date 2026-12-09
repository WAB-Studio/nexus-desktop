// The full window's embedded websites: each one is a separate webview laid over the content area (RF-08).
import { invoke } from "@tauri-apps/api/core";

/** Logical pixels of the window. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `focus` moves the keyboard into the website. */
export const showWebView = (module: string, bounds: Bounds, focus: boolean) =>
  invoke<void>("show_web_view", { module, bounds, focus });

export const hideWebViews = () => invoke<void>("hide_web_views");
