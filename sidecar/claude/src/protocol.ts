// JSON lines between the Rust core and this process: one `Request` per stdin line, one `Response`
// per stdout line, matched by `id`. Mirrors `src-tauri/src/adapters/claude/protocol.rs`.

export type Request = {
  id: number;
  text: string;
  /** A receipt's photo pasted or dropped with the phrase (RF-45). Never written to disk or logged (RNF-11). */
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

export type McpServer = {
  name: string;
  url: string;
  token: string;
  /** Only these tools may be called: the server's read-only ones. */
  readTools: string[];
};

export type Reply =
  | { kind: "command"; module: string; action: string; payload: unknown; labels: Labels; notes: Labels }
  | { kind: "choices"; modules: string[] }
  | { kind: "answer"; text: string };

/** `unavailable`: no session, no internet or no Claude Code; the bar keeps the phrase to retry. */
export type Failure = { kind: "unavailable" | "failed"; message: string };

export type Response =
  | { id: number; reply: Reply }
  | { id: number; output: unknown }
  | { id: number; error: Failure };
