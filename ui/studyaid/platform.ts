// What studyAid's screens need and each client does its own way: the PC's is Nexus's core (`ui/api/studyaid.ts`), the
// web's is the browser (`ui/web/studyaid.ts`). Each entry gives its own once, before anything is drawn. What is the same
// in both is written once above it, in `data/`.
import type { NewsEvent } from "studyaid-client/news";

/** How anything here fails: it rejects with this. `detail`, the server's answer, comes only with `refused`. */
export interface Failure {
  code: string;
  detail?: { status: number; message: string };
}

/** Calls `handler` each time it changes; answers how to stop. */
export type Told<T> = (handler: (value: T) => void) => Promise<() => void>;

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** An address of the server's API, and its shape without what the student has in it, for the journey. */
export interface Url {
  path: string;
  shape: string;
}

export interface Manner {
  /** Sent over and over: only its failure is in the journey. */
  quiet?: boolean;
  /** Sent also while `Platform.hold` is on: it asks no computer for anything and adds nothing to what was studied. */
  always?: boolean;
}

/** Whether the server is there. `code`: why not; without it, the first try has not ended. `news`: false while it answers
 * and only its news do not come. */
export interface Link {
  state: "up" | "down";
  news?: boolean;
  code?: string;
}

export interface Server {
  /** `null` where it answers nothing. */
  request<T>(method: Method, address: Url, body?: unknown, manner?: Manner): Promise<T>;
  /** Posts, and yields the events of the answer. It stops when the loop is left or `signal` aborts; a refusal is thrown
   * before the first event. */
  stream<E extends { event: string; data: unknown }>(address: Url, body: unknown, manner: Manner & { signal?: AbortSignal }): AsyncGenerator<E>;
  /** What `<audio>` and `<img>` take for a sound or an image of it. */
  media(address: Url): Promise<string>;
  link(): Promise<Link>;
  /** Tries now instead of waiting for the next try, and answers how it went. */
  reconnect(): Promise<Link>;
  onLink: Told<Link>;
  onNews: Told<NewsEvent>;
}

export interface FileOf {
  exerciseId: string;
  path: string;
}

/** A file as the student left it: with what was not sent yet, else as the server has it. */
export interface OpenedFile {
  /** `null`: there is no such file yet. */
  content: string | null;
  /** What this text comes from, for the edits made over it. It stays the same through the page's own saves. */
  version: string | null;
}

export interface Edit extends FileOf {
  /** The whole file. */
  content: string;
  /** The `version` of the text it was made over. */
  version: string | null;
}

/** An edit that is not on the server. `waiting`: on its way. `retrying`: it did not get there and is sent again by
 * itself. `refused`: the server does not take it. `conflict`: another device saved the file, and the student chooses. */
export interface UnsavedFile extends FileOf {
  state: "waiting" | "retrying" | "refused" | "conflict";
  /** Why, with `retrying` and `refused`. */
  error?: Failure;
}

/** The exercise's active time: `seconds` up to `since`, and running from then on; `null` while the student is away. */
export interface ActiveTime {
  exerciseId: string;
  seconds: number;
  since: number | null;
}

/** What the student writes and how long they are at it. It keeps both, sends them and tries again by itself. */
export interface Saving {
  /** Answers once it is kept here. */
  edit(edit: Edit): Promise<void>;
  open(file: FileOf): Promise<OpenedFile>;
  /** Sends now what is left of an exercise, its active time too. It rejects with why a file is not on the server. */
  flush(exerciseId: string): Promise<void>;
  /** Both sides of a conflict. */
  conflict(file: FileOf): Promise<{ mine: string; theirs: string }>;
  /** Ends a conflict, or forgets what was refused (`theirs`), and answers the file as it is now. */
  resolve(file: FileOf, keep: "mine" | "theirs"): Promise<OpenedFile>;
  /** Every edit that is not on the server, of every exercise. */
  unsaved(): Promise<UnsavedFile[]>;
  onUnsaved: Told<UnsavedFile[]>;
  /** The student is at the exercise now: it counts from here until `away`, or three minutes after the last report.
   * `recorded`: the seconds the page knows the server has. */
  active(exerciseId: string, recorded: number): Promise<void>;
  away(exerciseId: string): Promise<void>;
  /** When it starts, stops, or the server answers another total. */
  onTime: Told<ActiveTime>;
}

export interface Microphone {
  /** `take` gets its samples, mono at 16 kHz, as they come; it answers how to close it, and rejects with why it did not open. */
  open(take: (samples: Float32Array) => void): Promise<() => void>;
}

/** How the voices of what the student learns stand. */
export interface Voices {
  /** Qwen speaks, in the languages it has a voice for; the rest is Piper's. */
  qwen: boolean;
  /** Qwen is too slow to wait for: it says only what is new, as soon as it is written, and Piper the rest. */
  ahead: boolean;
  /** Not there yet, in the order they come. */
  missing: string[];
  downloading: { voice: string; percent: number } | null;
  /** The last try left some without coming. */
  failed: boolean;
}

/** With what the computers that work for the student speak and listen. */
export interface Standing {
  now(): Promise<Stands>;
  onChange: Told<Stands>;
  /** Tries again the voices that did not come. */
  again(): Promise<void>;
}

export interface Stands {
  voices: Voices;
  whisper: "here" | "coming" | "missing";
}

export interface Break {
  /** The exercise that waits. */
  exerciseId: string;
  /** Unix ms, whole. */
  ends: number;
  /** What the notice says, and what turns it off, in the student's language. */
  line: string;
  off: string;
}

export interface Platform {
  server: Server;
  saving: Saving;
  microphone: Microphone;
  standing: Standing;
  openLink(url: string): void;
  /** Where the person mends what only they can. Absent, the screen only says it. */
  openSettings?(section: "account" | "system" | "voice"): void;
  /** Someone else says the end of a break; `null`: the student went on. */
  onBreak?(rest: Break | null): void;
  /** Of a client that is no computer itself. While `on`, no computer of the student's can work: what changes something is
   * refused with `held`, but for what goes `always`. It is on until it is told. */
  hold?(on: boolean): void;
  /** Of one whose session is ended from these screens. */
  signOut?(): Promise<void>;
}

export let platform: Platform;
export const start = (its: Platform) => void (platform = its);
