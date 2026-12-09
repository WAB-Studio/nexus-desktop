// Outbox commands (T01 implements them in Rust).
import { invoke } from "@tauri-apps/api/core";
import type { Command } from "./interpret";

/** `queued`: the module didn't respond; the command is saved and retried (RF-39). */
export type Delivery = "sent" | "queued";

export const confirm = (command: Command) => invoke<Delivery>("confirm", { command });
