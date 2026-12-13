// Interpreter commands (T03 implements them in Rust). Types mirror `core::command`, `BarReply` and `core::options`.
import { Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "./invoke";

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
  /** Claude's doubts about a field, by the same JSON Pointer; shown under it, never sent. */
  notes?: Labels;
}

export interface CardField {
  name: string;
  value: unknown;
}

export type FieldFormat =
  | { kind: "money" }
  | { kind: "options"; tool: string; label: string }
  | { kind: "folders"; tool: string }
  | { kind: "longText" }
  | { kind: "date" }
  | { kind: "dateTime" }
  | { kind: "secret" }
  | { kind: "batch" };

export interface Card extends Draft {
  fields: CardField[];
  /** By property name, at any depth. */
  formats: Record<string, FieldFormat>;
  /** Required fields the phrase didn't give: empty on the card, filled before it can be saved. */
  missing?: string[];
  /** UI only, never sent: the currency of the account picked in each account field, from its list (R4-14). */
  currencies?: Labels;
}

export interface FieldOption {
  id: string;
  label: string;
  /** An account's currency, when its row has one. */
  currency?: string;
}

export type BarReply =
  | { kind: "card"; card: Card }
  | { kind: "choices"; modules: string[] }
  | { kind: "answer"; text: string; sources: Source[] };

/** RF-05: an item an answer was read from; `module` is its app's id, which opens its view. */
export interface Source {
  module: string;
  label: string;
}

/** RF-03: the phrase and text answer just before; a follow-up is read in their context. */
export interface Exchange {
  phrase: string;
  answer: string;
}

/** The longest phrase the bar takes; the core refuses longer ones too. */
export const MAX_PHRASE = 4000;
/** RF-49: the longest pasted text that goes beside the phrase; the core refuses longer ones too. */
export const MAX_PASTED = 100_000;

/** RF-49: an image (any photo or screenshot, redrawn as PNG or JPEG when needed) or a PDF sent with a new phrase. */
export interface Attachment {
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
  /** Base64, without the `data:` prefix. */
  data: string;
}

/**
 * `current`: the card being corrected by text; `module`: the one picked from the choices; `asSecret`: "Save as a
 * secret" on Nodex's refusal (RNF-09); `image`: read with the phrase (RF-49); `pasted`: a long pasted text read in full with it (RF-49). Without internet or Claude it fails with `unavailable` and nothing is saved
 * (RF-38). RF-05: while Claude writes an answer, `onText` gets each new piece to append; the reply's text replaces them.
 */
export const interpret = (
  text: string,
  current: Draft | null,
  module: string | null,
  previous: Exchange | null = null,
  asSecret = false,
  onText?: (piece: string) => void,
  image: Attachment | null = null,
  pasted: string | null = null,
) =>
  invoke<BarReply>("interpret", {
    text,
    previous,
    current,
    module,
    asSecret,
    onText: new Channel<string>(onText),
    image,
    pasted,
  });

/** RF-05: stops the answer being written. */
export const cancelInterpret = () => invoke<void>("cancel_interpret");

/** Mirrors `core::card_check::CardProblems`: what keeps the card from being saved, decided by the core. */
export interface CardProblems {
  canSave: boolean;
  /** Required fields still empty. */
  missing: string[];
  /** Amounts the app won't take, by JSON Pointer; `kind` is the key under `bar.errors`. */
  amounts: Record<string, { kind: "amount" } | { kind: "amountTooLarge"; max: number }>;
  /** RF-10: the products' cents and the total, when they don't add up. */
  splitsGap: { sum: number; total: number | null } | null;
  /** R4-14: the amount's currency against what the app would record it in. */
  currency: { amount: string; account: string; sent: string } | null;
}

/** Asked after every change to the card: the UI shows the answer, it doesn't work it out. */
export const cardProblems = ({ command, labels, missing, currencies }: Card) =>
  invoke<CardProblems>("card_problems", { card: { command, labels, missing: missing ?? [], currencies: currencies ?? {} } });

/** RF-03: what an id field of the card can be changed to. */
export const cardOptions = (module: string, action: string, field: string) =>
  invoke<FieldOption[]>("card_options", { module, action, field });

/** RF-74: a tool Claude calls while it handles a phrase; `target` is what `open` opens. Mirrors `claude::Step`. */
export interface Step {
  tool: string;
  target?: string;
}

/** RF-74: each step of the phrase being answered, as it happens. Mirrors `claude::STEP`. */
export const onClaudeStep = (handler: (step: Step) => void) =>
  listen<Step>("claude-step", (event) => handler(event.payload));
