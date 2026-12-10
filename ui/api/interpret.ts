// Interpreter commands (T03 implements them in Rust). Types mirror `core::command`, `BarReply` and `core::options`.
import { invoke } from "@tauri-apps/api/core";

export interface Command {
  id: string;
  module: string;
  action: string;
  payload: Record<string, unknown>;
}

/** JSON Pointer into the payload → an id's name or an amount's ISO currency. Only shown, never sent. */
export type Labels = Record<string, string>;

export interface Draft {
  command: Command;
  labels: Labels;
}

export interface CardField {
  name: string;
  value: unknown;
}

export type FieldFormat =
  | { kind: "money" }
  | { kind: "options"; tool: string; label: string }
  | { kind: "folders"; tool: string }
  | { kind: "longText" };

export interface Card extends Draft {
  fields: CardField[];
  /** By property name, at any depth. */
  formats: Record<string, FieldFormat>;
}

export interface FieldOption {
  id: string;
  label: string;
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

/** RF-03: the phrase and text answer just before; a follow-up is read in their context. */
export interface Exchange {
  phrase: string;
  answer: string;
}

/** `current`: the card being corrected by text; `module`: the one picked from the choices. */
export const interpret = (
  text: string,
  current: Draft | null,
  module: string | null,
  previous: Exchange | null = null,
) => invoke<BarReply>("interpret", { text, previous, current, module });

/** RF-03: what an id field of the card can be changed to. */
export const cardOptions = (module: string, action: string, field: string) =>
  invoke<FieldOption[]>("card_options", { module, action, field });
export const nextQueued = () => invoke<QueuedPhrase | null>("next_queued");
