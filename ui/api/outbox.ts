// Outbox commands (T01 implements them in Rust).
import { invoke } from "@tauri-apps/api/core";
import type { Command } from "./interpret";

export const confirm = (command: Command) => invoke<void>("confirm", { command });
