import { useSyncExternalStore } from "react";

/** Percent of Nexus's own sizes (tokens.css, `.theme-studyaid`). Nexus's views don't zoom, and here one reads for long. */
export const TEXT_SIZES = ["90", "100", "110", "125", "150"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

const KEY = "studyaid.textSize";
const kept = () => TEXT_SIZES.find((size) => size === localStorage.getItem(KEY)) ?? "100";

let size = kept();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function setTextSize(next: TextSize) {
  size = next;
  localStorage.setItem(KEY, next);
  listeners.forEach((listener) => listener());
}

export const useTextSize = () => [useSyncExternalStore(subscribe, () => size), setTextSize] as const;
