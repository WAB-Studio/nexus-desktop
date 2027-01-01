// JSON lines between the Rust core and this process: one `Request` per stdin line, one `Response`
// per stdout line, matched by `id`. Mirrors `src-tauri/src/adapters/claude/protocol.rs`.

export type Request = {
  id: number;
  text: string;
  /** A receipt's photo pasted or dropped with the phrase (RF-49). Never written to disk or logged (RNF-11). */
  image?: Image | null;
  model: string;
  /** Enabled modules; when the user picked one from the choices, only that one. */
  modules: ModuleSpec[];
  /** The card being corrected by text, if any. */
  current: Draft | null;
  /** Read-only data sources for questions (RF-05). */
  mcpServers: McpServer[];
  /** The module was picked from the choices (RF-04): it is the only one offered, so no "choices" can come back. */
  picked: boolean;
  /** The UI language: the card's notes are written in it. */
  language: "es" | "en";
};

/** Stops the phrase with that request id (Esc in the bar); nothing is answered for it. */
export type CancelRequest = { cancel: number };

export type Image = {
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
  /** Base64, without a `data:` prefix. */
  data: string;
};

/** Read `text` following `instructions` and answer with JSON matching `schema` (meetings). */
export type ExtractRequest = {
  id: number;
  model: string;
  /** Settings › Meetings › Summaries. */
  effort: "low" | "medium" | "high";
  extract: { instructions: string; text: string; schema: Record<string, unknown> };
};

/**
 * The meeting copilot (RF-44): `ask` streams `chunk` responses and then the whole text as `output`; `warm` starts
 * Claude Code ahead of the first question and answers at once.
 */
export type CopilotRequest = {
  id: number;
  model: string;
  copilot: { kind: "ask"; prompt: string } | { kind: "warm" };
};

/**
 * A conversation turn (RF-61): `prompt` carries the whole conversation; the reply matches `schema`, and its `text`
 * streams as `chunk` responses before the whole reply comes as `output`. Only Nexus's read servers are offered.
 */
export type ChatRequest = {
  id: number;
  model: string;
  chat: { system: string; prompt: string; schema: Record<string, unknown>; mcpServers: McpServer[] };
};

/** RF-40: the PC's Claude Code as it is, or once updated. */
export type ClaudeCodeRequest = { id: number; claudeCode: "read" | "update" };

/** `models`: every one it offers, by the value it takes (`opus`, or an explicit id) and the id that means today. */
export type ClaudeCode = { version: string; models: { value: string; id: string }[] };

export type ModuleSpec = {
  id: string;
  rules: string;
  actions: { name: string; schema: object }[];
};

/**
 * Display only, never sent to the app: JSON Pointer into the payload → an id's name or an amount's ISO currency.
 */
export type Labels = Record<string, string>;

/** `notes`: Claude's doubts about a field, by the same JSON Pointer; shown under it. */
export type Draft = {
  command: { module: string; action: string; payload: unknown };
  labels: Labels;
  notes?: Labels;
};

/**
 * A module's read-only tools, served by Nexus itself on 127.0.0.1 (RF-05): it lists and runs only the tools the app
 * marks read-only, so every tool of the server may be called. `token` is Nexus's local key, not the session's.
 */
export type McpServer = {
  name: string;
  url: string;
  token: string;
};

/**
 * RF-74: a tool Claude calls while it handles a bar phrase, shown in the bar as what it is doing. `target` is what
 * `open` opens: for the bar only, never logged.
 */
export type Step = { tool: string; target?: string };

/** Where an answer's data came from: the module and the item, shown as a link that opens the module. */
export type Source = { module: string; label: string };

export type Reply =
  | { kind: "command"; module: string; action: string; payload: unknown; labels: Labels; notes: Labels }
  | { kind: "choices"; modules: string[] }
  | { kind: "answer"; text: string; sources: Source[] };

/**
 * `unavailable`: no session, no internet or no Claude Code; the bar keeps the phrase to retry.
 * `code` is a snake_case word (`reason.ts`), never error text: it goes to the log.
 */
export type Failure = { kind: "unavailable" | "failed"; code: string };

export type Response =
  | { id: number; reply: Reply }
  | { id: number; output: unknown }
  /** A piece of an answer's text, before its reply. */
  | { id: number; chunk: string }
  | { id: number; step: Step }
  | { id: number; error: Failure };
