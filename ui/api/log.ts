// The log table (RF-67): Tauri commands. Types mirror `commands/app_log.rs`.
import { invoke } from "./invoke";

export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
  /** Unix ms. */
  at: number;
  level: LogLevel;
  area: string;
  message: string;
}

export interface LogPage {
  /** Newest first, at most 500. */
  entries: LogEntry[];
  /** Every area with lines. */
  areas: string[];
}

/** `null` filters nothing. */
export const logEntries = (level: LogLevel | null, area: string | null) =>
  invoke<LogPage>("log_entries", { level, area });
export const clearLog = () => invoke<void>("clear_log");
/** Every line since `since` (Unix ms), oldest first: the journey Settings copies. */
export const logJourney = (since: number) => invoke<LogEntry[]>("log_journey", { since });
