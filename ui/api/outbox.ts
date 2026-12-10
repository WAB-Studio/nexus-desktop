// Outbox commands. Types mirror `core::outbox`.
import { invoke } from "@tauri-apps/api/core";
import type { Command, Labels } from "./interpret";

/** `pending`: being sent now. */
export type CommandStatus = "pending" | "sent" | "failed";

export interface HistoryEntry {
  command: Command;
  status: CommandStatus;
  /** Unix milliseconds. */
  savedAt: number;
  /** What its card showed for ids and amounts. */
  labels: Labels;
  /** What the app flagged in what it wrote (HomeFund: probably not its money model), to fix there. */
  warnings: string[];
}

/**
 * Enter or Retry on a card: sent now (RF-39). Fails with `unavailable` (the app didn't answer) or `failed` (the app
 * refused it; `detail` says why). Sending the same command again never applies it twice. Saved, it answers the
 * app's warnings on what it wrote (RF-11).
 */
export const confirm = (command: Command, labels: Labels) => invoke<string[] | null>("confirm", { command, labels });

/** Newest first. */
export const history = () => invoke<HistoryEntry[]>("history");
