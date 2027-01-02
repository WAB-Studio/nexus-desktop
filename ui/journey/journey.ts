// RF-67: the window's journey in the log, so a failure can be followed from the log alone: the views the person
// opens, what they click, every command and how long it took, and crashes. Never what they type or read: names, ids,
// counts and durations only. Lines wait in a buffer and go about once a second, at once for a failure, so logging
// never holds the UI. Where they go, each entry says.
import { useEffect, useMemo } from "react";
import { actionName } from "./actionName";

type Level = "info" | "warn" | "error";
export type Line = { at: number; level: Level; message: string };

const FLUSH_MS = 1000;
// A view stuck in a loop can't grow the buffer without end; the rest of that second is dropped.
const MAX_BUFFER = 300;
// React's development double run (StrictMode) and a double click give the same line twice.
const SAME_LINE_MS = 150;

let buffer: Line[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let last = { key: "", at: 0 };
/** Without it nothing is kept. */
let send: ((events: Line[]) => Promise<void>) | undefined;

function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (buffer.length === 0) return;
  const events = buffer;
  buffer = [];
  // Its own failure is not recorded: that would loop.
  send!(events).catch(() => {});
}

/** One line of the journey. `key` is what makes two lines the same one (a view's name, without its duration). */
export function track(message: string, level: Level = "info", key = message) {
  if (!send) return;
  const at = Date.now();
  if (key === last.key && at - last.at < SAME_LINE_MS) return;
  last = { key, at };
  if (buffer.length >= MAX_BUFFER) return;
  buffer.push({ at, level, message });
  if (level !== "info") flush();
  else timer ??= setTimeout(flush, FLUSH_MS);
}

/** A view on screen: `view <scope> <name>`, with the time from choosing it to its first paint. */
export function useView(scope: string, name: string) {
  const chosen = useMemo(() => performance.now(), [name]);
  useEffect(() => {
    const ms = Math.round(performance.now() - chosen);
    track(`view ${scope} ${name} (${ms} ms)`, "info", `view ${scope} ${name}`);
  }, [scope, name]);
}

/** An error's kind and message and where it was thrown; a command's failure by its code, never its detail. */
export function describe(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string")
    return `code ${error.code}`;
  if (error instanceof Error) {
    const where = error.stack?.match(/(ui\/[\w/.-]+|assets\/[\w.-]+):(\d+)/);
    return `${error.name}: ${error.message.slice(0, 200)}${where ? ` at ${where[1]}:${where[2]}` : ""}`;
  }
  return typeof error;
}

/** The components a crash went through, innermost first: names only. */
export const components = (stack: string | null | undefined) =>
  [...(stack ?? "").matchAll(/at (\w+)/g)]
    .slice(0, 6)
    .map((found) => found[1])
    .join(" < ");

/** Once per window, before its first render: clicks, crashes, and the window shown, hidden and closed. */
export function startJourney(to: typeof send) {
  if (send) return;
  send = to;
  track("window opened");
  // Capture: a click a view stops still counts.
  document.addEventListener(
    "click",
    (event) => {
      const name = actionName(event.target);
      if (name) track(`click ${name}`);
    },
    true,
  );
  window.addEventListener("error", (event) => track(`crash: ${describe(event.error ?? event.message)}`, "error"));
  window.addEventListener("unhandledrejection", (event) =>
    track(`unhandled rejection: ${describe(event.reason)}`, "error"),
  );
  document.addEventListener("visibilitychange", () => {
    track(document.visibilityState === "visible" ? "window shown" : "window hidden");
    if (document.visibilityState === "hidden") flush();
  });
  window.addEventListener("pagehide", () => {
    track("window closed");
    flush();
  });
}
