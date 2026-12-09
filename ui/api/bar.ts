// The bar's own window: it fits its content and hides instead of closing (RNF-01).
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

/** A phrase the core hands the bar, for one module (RF-26: the word selected in another app). Mirrors `bar::PHRASE`. */
export const onPhrase = (handler: (text: string, module: string) => void) =>
  listen<{ text: string; module: string }>("bar-phrase", (event) =>
    handler(event.payload.text, event.payload.module),
  );
