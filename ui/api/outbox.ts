// Outbox commands (T01 implements them in Rust). Types mirror `core::outbox`.
import { invoke } from "@tauri-apps/api/core";
import type { Command } from "./interpret";

export type CommandStatus = "pending" | "sent" | "failed" | "discarded";

export interface HistoryEntry {
  command: Command;
  status: CommandStatus;
  /** Unix milliseconds. */
  savedAt: number;
}

/** `queued`: the module didn't respond; the command is saved and retried (RF-39). */
export type Delivery = "sent" | "queued";

export const confirm = (command: Command) => invoke<Delivery>("confirm", { command });

/** Newest first. */
export const history = () => invoke<HistoryEntry[]>("history");

/** A raw text waiting for Claude (RF-38). */
export interface QueuedText {
  id: number;
  text: string;
}

/** What waits: texts for Claude (RF-38) and confirmed commands for their module (RF-39). */
export interface Pending {
  texts: QueuedText[];
  commands: Command[];
}

export const queue = () => invoke<Pending>("queue");

/** One text or command; with neither, everything pending. */
export const discardPending = (target: { text?: number; command?: string }) =>
  invoke<void>("discard_pending", { text: target.text ?? null, command: target.command ?? null });

/** The bar interprets the text again now; if Claude is still away it goes back to the queue. */
export const retryQueued = (id: number) => invoke<void>("retry_queued", { id });
