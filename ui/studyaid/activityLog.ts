// The activity log: what the student does in studyAid (its pages, tabs, what they press, typing, quiet spells and time
// away), sent in batches to POST /api/log. It listens to the module's own element and only while it shows: what they do
// in the rest of Nexus is never in it. Of what is copied or pasted, only the length.
import { useEffect, useLayoutEffect, type RefObject } from "react";
import { useLocation } from "react-router";
import { localTs, type LogEntry } from "studyaid-client/activity-log";
import { ApiError } from "../api/studyaid";
import { inEditor } from "../common/code/inEditor";
import { api } from "./data/client";

const FLUSH_MS = 10_000;
/** Without input for this long, the student is quiet; the spell is logged when they come back. */
const QUIET_AFTER_MS = 60_000;
/** Typing in the same place with pauses shorter than this is one entry. */
const TYPING_PAUSE_MS = 15_000;
const MAX_PENDING = 2_000;
const MAX_BATCH = 500;
const LABEL_CHARS = 80;
const PRESSED = 'button, a, [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], summary';

let pending: LogEntry[] = [];
/** Changes with whose they are. */
let whose = 0;
/** When the view was last hidden; it is `null` while it shows and before it first does. */
let leftAt: number | null = null;
/** The page on screen; empty before the first. */
let page = "";

/** Adds an entry, stamped now (or at `at`) with the local clock and the exercise on screen. */
function log(type: LogEntry["type"], fields: Omit<LogEntry, "ts" | "type"> = {}, at = Date.now()) {
  const exercise = /^\/exercises\/([^/]+)/.exec(page)?.[1];
  pending.push({
    ts: localTs(at, -new Date(at).getTimezoneOffset()),
    type,
    ...(exercise && { exerciseId: decodeURIComponent(exercise) }),
    ...fields,
  });
  pending = pending.slice(-MAX_PENDING);
}

/** What was not sent was of who signed out: the next one's log starts empty. */
export function forgetActivity() {
  whose++;
  pending = [];
  leftAt = null;
}

async function flush() {
  if (pending.length === 0) return;
  const mine = whose;
  const entries = pending.splice(0, MAX_BATCH);
  try {
    await api.log(entries);
  } catch (error) {
    // Refused, it would be again; signed out, it has nobody to go to; without a server, later.
    if (mine === whose && !["refused", "sign_in_required"].includes((error as ApiError).code)) pending.unshift(...entries);
  }
}

/** What a pressed element is, in a few words: its role and its label. */
function describe(element: Element) {
  const role = element.getAttribute("role") ?? element.tagName.toLowerCase();
  const label =
    element.getAttribute("aria-label") ||
    element.getAttribute("title") ||
    (element.textContent ?? "").replace(/\s+/g, " ").trim();
  return `${role} «${label.slice(0, LABEL_CHARS)}»`;
}

/** Where the student is typing: the code editor, or the field's label. */
function typingTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return "page";
  if (inEditor(target)) return "editor";
  const field = target.closest("textarea, input, [contenteditable=true]");
  if (!field) return "page";
  const label = ["aria-label", "placeholder", "name"].map((name) => field.getAttribute(name)).find(Boolean);
  return (label ?? field.tagName.toLowerCase()).slice(0, LABEL_CHARS);
}

/** Records what happens in `root` while the component shows: another sidebar entry is time away. */
export function useActivityLog(root: RefObject<HTMLElement | null>) {
  const { pathname } = useLocation();
  // Before any other effect, so what a new page logs is already its own.
  useLayoutEffect(() => {
    const moved = page !== "" && page !== pathname;
    page = pathname;
    if (moved) log("page", { page });
  }, [pathname]);
  useEffect(() => start(root.current!), [root]);
}

function start(root: HTMLElement) {
  if (leftAt === null) log("open", { page });
  else log("visible", { ms: Date.now() - leftAt });
  leftAt = null;

  let lastInput = Date.now();
  let quietSince: number | null = null;
  const onInput = () => {
    const now = Date.now();
    if (quietSince !== null) log("idle", { ms: now - quietSince }, quietSince);
    quietSince = null;
    lastInput = now;
  };

  let typing: { target: string; keys: number; first: number; last: number } | null = null;
  const endTyping = () => {
    if (typing) log("typing", { target: typing.target, keys: typing.keys, ms: typing.last - typing.first }, typing.first);
    typing = null;
  };
  const onKey = (event: KeyboardEvent) => {
    onInput();
    if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(event.key)) return;
    const target = typingTarget(event.target);
    const now = Date.now();
    if (typing && (typing.target !== target || now - typing.last > TYPING_PAUSE_MS)) endTyping();
    typing ??= { target, keys: 0, first: now, last: now };
    typing.keys++;
    typing.last = now;
  };
  const onClick = (event: MouseEvent) => {
    onInput();
    const pressed = (event.target as Element).closest(PRESSED);
    if (pressed) log("click", { target: describe(pressed) });
  };
  const onCopy = () => {
    const chars = document.getSelection()?.toString().length;
    if (chars) log("copy", { chars });
  };
  const onPaste = (event: ClipboardEvent) => {
    const chars = event.clipboardData?.getData("text").length;
    if (chars) log("paste", { chars, target: typingTarget(event.target) });
  };

  const hidden = () => document.visibilityState === "hidden";
  let hiddenAt = hidden() ? Date.now() : null;
  let blurredAt: number | null = null;
  const onVisibility = () => {
    if (hidden()) {
      endTyping();
      hiddenAt = Date.now();
      log("hidden");
      void flush();
    } else if (hiddenAt !== null) {
      log("visible", { ms: Date.now() - hiddenAt });
      hiddenAt = null;
      onInput();
    }
  };
  const onBlur = () => {
    // Hiding the window also blurs it: that is logged as hidden.
    if (hidden()) return;
    blurredAt = Date.now();
    log("blur");
  };
  const onFocus = () => {
    if (blurredAt === null) return;
    log("focus", { ms: Date.now() - blurredAt });
    blurredAt = null;
    onInput();
  };
  const onPageHide = () => {
    endTyping();
    void flush();
  };

  const tick = setInterval(() => {
    const now = Date.now();
    if (typing && now - typing.last > TYPING_PAUSE_MS) endTyping();
    // Away from the window is not quiet: it is logged as hidden or blur.
    if (quietSince === null && hiddenAt === null && blurredAt === null && now - lastInput > QUIET_AFTER_MS)
      quietSince = lastInput;
    void flush();
  }, FLUSH_MS);

  const stop = new AbortController();
  const { signal } = stop;
  const early = { capture: true, passive: true, signal };
  root.addEventListener("keydown", onKey, early);
  root.addEventListener("click", onClick, early);
  for (const type of ["wheel", "scroll", "pointermove"]) root.addEventListener(type, onInput, early);
  root.addEventListener("copy", onCopy, early);
  root.addEventListener("paste", onPaste, early);
  window.addEventListener("blur", onBlur, { signal });
  window.addEventListener("focus", onFocus, { signal });
  window.addEventListener("pagehide", onPageHide, { signal });
  document.addEventListener("visibilitychange", onVisibility, { signal });

  return () => {
    stop.abort();
    clearInterval(tick);
    endTyping();
    leftAt = Date.now();
    log("hidden");
    void flush();
  };
}

/** Logs a tab each time it becomes the visible one in its area (`center`, `right`). */
export function useLogTab(area: string, tab: string | null | undefined) {
  useEffect(() => {
    if (tab) log("tab", { area, tab });
  }, [area, tab]);
}
