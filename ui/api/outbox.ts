// Outbox commands (T01 implements them in Rust). Types mirror `core::outbox`.
import { invoke } from "@tauri-apps/api/core";
import type { Command } from "./interpret";

export type CommandStatus = "pending" | "sent" | "failed";

export interface HistoryEntry {
  command: Command;
  status: CommandStatus;
  /** Unix milliseconds. */
  savedAt: number;
}

export const confirm = (command: Command) => invoke<void>("confirm", { command });

/** Newest first. */
export const history = () => invoke<HistoryEntry[]>("history");

/** Raw texts waiting for Claude (RF-38). */
export const queue = () => invoke<string[]>("queue");
