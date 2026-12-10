// Home's "Your day" card (RF-44). Types mirror `day_summary/mod.rs`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** A section: its module is off (left out), its app didn't answer, or what it read. */
export type Part<T> = { state: "off" } | { state: "down" } | { state: "ready"; value: T };

export interface DaySummary {
  shown: boolean;
  money: Part<{ currency: string; cents: number }[]>;
  work: Part<{ seconds: number; apps: { app: string; seconds: number }[] }>;
  meetings: Part<{ title: string | null; startedAtMs: number; pending: string[] }[]>;
  /** `more`: WordBook returned its maximum, there may be more. */
  words: Part<{ words: string[]; more: boolean }>;
}

export const daySummary = () => invoke<DaySummary>("day_summary");

/** The evening hour came, or its notification was pressed (`day_summary::runtime::DAY_SUMMARY_READY`). */
export const onDaySummaryReady = (handler: () => void) => listen("day-summary-ready", () => handler());
