// Interpreter commands (T03 implements them in Rust). Types mirror `core::command` and `BarReply`.
import { invoke } from "@tauri-apps/api/core";

export interface Command {
  id: string;
  module: string;
  action: string;
  payload: Record<string, unknown>;
}

export interface CardField {
  name: string;
  value: unknown;
}

export interface Card {
  command: Command;
  fields: CardField[];
}

export type BarReply =
  | { kind: "card"; card: Card }
  | { kind: "choices"; modules: string[] }
  | { kind: "answer"; text: string }
  | { kind: "queued" };

/** A phrase typed while Claude was away (RF-38); `reply` is null when Claude couldn't make a card. */
export interface QueuedPhrase {
  text: string;
  reply: BarReply | null;
}

/** `current`: the card being corrected by text; `module`: the one picked from the choices. */
export const interpret = (text: string, current: Command | null, module: string | null) =>
  invoke<BarReply>("interpret", { text, current, module });

export const nextQueued = () => invoke<QueuedPhrase | null>("next_queued");
