// A read's last answer, so a view shows it at once and reads again behind it (RF-07, RF-12). Two layers: the core's
// encrypted store, read once when the window starts so a reopened window has it on its first render, and
// sessionStorage (through reloadState) for F5. Only what a view shows; never a key or a token.
import { useCallback, useState } from "react";
import { keepView, viewCache } from "../api/viewCache";
import { remember, restored } from "../window/reloadState";

const PREFIX = "kept:";
// Writes to the core are gathered, and never put off: who writes without a pause loses a second at most.
const WRITE_MS = 1_000;

let fromCore: Record<string, unknown> = {};
const unwritten = new Map<string, unknown>();
const keys = new Set<string>();
let timer: number | undefined;

/** Before the window's first render. Without the core (tests, a failed read) views just start empty. */
export async function loadKept() {
  try {
    fromCore = (await viewCache()) ?? {};
  } catch {
    fromCore = {};
  }
}

export function kept<T>(key: string): T | null {
  keys.add(key);
  const saved = restored(PREFIX + key);
  if (saved !== null) {
    try {
      return JSON.parse(saved) as T;
    } catch {
      // Fall back to the core's.
    }
  }
  return (fromCore[key] as T | undefined) ?? null;
}

export function keep(key: string, value: unknown) {
  keys.add(key);
  remember(PREFIX + key, JSON.stringify(value));
  unwritten.set(key, value);
  timer ??= window.setTimeout(write, WRITE_MS);
}

function write() {
  window.clearTimeout(timer);
  timer = undefined;
  for (const [key, value] of unwritten) keepView(key, value).catch(() => {});
  unwritten.clear();
}
window.addEventListener("pagehide", write);

/** On sign-out: the core forgets its copy itself. */
export function forgetKept() {
  unwritten.clear();
  for (const key of keys) remember(PREFIX + key, null);
  fromCore = {};
}

/** `useState` that starts from the last answer kept under `key` (`null` if none) and keeps every new one. */
export function useKept<T>(key: string): [T | null, (value: T) => void] {
  const [value, setValue] = useState(() => kept<T>(key));
  const set = useCallback(
    (next: T) => {
      keep(key, next);
      setValue(next);
    },
    [key],
  );
  return [value, set];
}
