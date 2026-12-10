// The bar's own window: it fits its content and hides instead of closing (RNF-01).
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";

export const hideBar = () => getCurrentWindow().hide();

/** Keeps the window as tall as `element`; returns the cleanup. */
export function fitBarTo(element: HTMLElement) {
  const window = getCurrentWindow();
  const observer = new ResizeObserver(() =>
    window.setSize(new LogicalSize(element.offsetWidth, element.offsetHeight)),
  );
  observer.observe(element);
  return () => observer.disconnect();
}

/**
 * A phrase the core hands the bar, for one module or any (RF-26: the word selected in another app; RF-38: Retry
 * on a queued text). Mirrors `bar::PHRASE`.
 */
export const onPhrase = (handler: (text: string, module: string | null) => void) =>
  listen<{ text: string; module: string | null }>("bar-phrase", (event) =>
    handler(event.payload.text, event.payload.module),
  );

/** RF-01: the bar lost the focus (a click outside, Alt+Tab). */
export const onBarBlur = (handler: () => void) =>
  getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (!focused) handler();
  });

/** RNF-05: signed out, the bar sends the person to the main window's sign-in. */
export const openMainWindow = () => invoke<void>("open_main_window");
