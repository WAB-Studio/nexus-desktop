// The bar's own window: it fits its content and hides instead of closing (RNF-01).
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";
import { currentMonitor, getCurrentWindow, LogicalSize, PhysicalPosition } from "@tauri-apps/api/window";

/** Hides the bar; `why` (a fixed code, never what was typed) goes to the log (RF-67), and the core hides it too, as
 * a bar shown without the focus isn't hidden by `hide` alone. Closing the bar ends its voice session (RF-06): a blur
 * that leaves it open never does. */
export const hideBar = (why: string) => {
  invoke<void>("log_bar_close", { why, kept: false }).catch(() => {});
  invoke<void>("cancel_dictation").catch(() => {});
  return getCurrentWindow().hide();
};

/** A blur or Esc that left the bar open, and why, for the log. */
export const logBarKept = (why: string) => invoke<void>("log_bar_close", { why, kept: true }).catch(() => {});

/** Mirror `bar::WIDTH` and `bar::HEIGHT`: the design width and the input alone. */
const WIDTH = 640;
const MIN_HEIGHT = 56;
/** RF-01: a long answer grows the bar up to this share of the screen's work area, then scrolls inside it. */
const MAX_SHARE = 0.6;

/**
 * Keeps the window as tall as `bar` would be with all of `body` showing, at most `MAX_SHARE` of the screen's work
 * area: past that `body` scrolls inside the bar (`bar-clamped`), which never outgrows the window. A taller window
 * first moves up so its bottom stays on the screen. `content` is `body`'s only child: its height changes even while
 * `body` is clamped. Returns the cleanup. One resize per frame, and only when the height really changed: resizing on
 * every observation made the bar oscillate.
 */
export function fitBarTo(bar: HTMLElement, body: HTMLElement, content: HTMLElement) {
  const window = getCurrentWindow();
  let shown = 0;
  let frame = 0;
  let fitting = Promise.resolve();
  const fit = async () => {
    const area = (await currentMonitor())?.workArea;
    const scale = await window.scaleFactor();
    const screenHeight = area ? area.size.height / scale : screen.availHeight;
    const max = Math.floor(screenHeight * MAX_SHARE);
    // What `body` hides while it is clamped or the window is catching up.
    const natural = Math.ceil(bar.offsetHeight + body.scrollHeight - body.clientHeight);
    const height = Math.max(MIN_HEIGHT, Math.min(natural, max));
    document.documentElement.classList.toggle("bar-clamped", natural > max);
    if (height === shown) return;
    shown = height;
    // Centered when shown, the bar would grow past the screen's bottom (over the taskbar, cut off): it moves up.
    if (area) {
      const position = await window.outerPosition();
      const bottom = area.position.y + area.size.height;
      const top = Math.max(area.position.y, Math.min(position.y, bottom - Math.ceil(height * scale)));
      if (top !== position.y) await window.setPosition(new PhysicalPosition(position.x, top));
    }
    // The width is fixed: measuring it fed the window's own frame back in and shrank the bar on every resize.
    await window.setSize(new LogicalSize(WIDTH, height));
  };
  const observer = new ResizeObserver(() => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      fitting = fitting.then(fit).catch(() => {});
    });
  });
  observer.observe(bar);
  observer.observe(content);
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}

/** A phrase the core hands the bar, for one module or any (RF-26: the word selected in another app). Mirrors
 * `bar::PHRASE`. */
export const onPhrase = (handler: (text: string, module: string | null) => void) =>
  listen<{ text: string; module: string | null }>("bar-phrase", (event) =>
    handler(event.payload.text, event.payload.module),
  );

/** RF-01: the shortcut showed the bar, maybe while it was already open (no focus event then). Mirrors `bar::SHOWN`. */
export const onBarShown = (handler: () => void) => listen("bar-shown", () => handler());

/** RF-01: whether the focus went outside Nexus; a Nexus window taking it leaves the bar open. */
export const barFocusLeftNexus = () => invoke<boolean>("bar_focus_left_nexus");

/** RNF-07: what the bar shows, for the test MCP's `read_state` and `wait_bar`; the core keeps it only in a test run. */
export const reportBarState = (state: Record<string, unknown>) =>
  invoke<void>("report_bar_state", { state }).catch(() => {});

/** RF-01: the bar lost the focus (a click outside, Alt+Tab). */
export const onBarBlur = (handler: () => void) =>
  getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (!focused) handler();
  });

/** RNF-05: signed out, the bar sends the person to the main window's sign-in; `view` opens it on a view. */
export const openMainWindow = (view?: string) => invoke<void>("open_main_window", view ? { view } : {});

/** RF-01: a result that came after the working card was closed shows the bar again, without taking the focus. */
export const showBarResult = () => invoke<void>("show_bar_result");
