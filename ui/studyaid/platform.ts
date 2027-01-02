// What studyAid's screens need and each client does its own way: the PC's is Nexus's core (`ui/api/studyaid.ts`), the
// web's is the browser (`ui/web/studyaid.ts`). Each entry gives its own once, before anything is drawn. What is the same
// in both is written once above it, in `data/`.
import type { NewsEvent } from "studyaid-client/news";
import { openLinksWith } from "../common/code/links";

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
  /** The server answers once a computer has done something: it is waited for, for minutes. */
  held?: boolean;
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
  /** Answers once it gives sound, and rejects with why it did not open. `take` gets its samples as they come, 16 bits, mono,
   * at 16 kHz; `ended`: it stopped by itself, as when it is unplugged. What it answers closes it, and ends once the last
   * sample was given. */
  open(take: (samples: Int16Array) => void, ended: () => void): Promise<() => Promise<void>>;
}

/** Something said aloud, from its first moment until its words are where they go. */
export interface Recording {
  id: string;
  /** Where it is said: the same each time that place opens. */
  place: string;
  /** BCP-47. */
  language: string;
  /** Only its words are wanted: the server forgets it once they are where they go. */
  dictation: boolean;
  /** How many there are; the last one grows while it is said. */
  blocks: number;
  seconds: number;
  /** Its words are where they go: only the server's copy is left to delete. */
  done?: boolean;
}

/** What is said aloud, on this device until the server has it: also after the page closes, and for the account that said it
 * alone. */
export interface Recordings {
  /** The oldest first. */
  all(): Promise<Recording[]>;
  /** Answers once it is kept. `last`: its last block so far, a WAV. */
  keep(recording: Recording, last?: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Puts a block on the server, and forgets it once it is there. One that is not here is there already. */
  send(id: string, block: number, address: Url): Promise<void>;
  forget(id: string): Promise<void>;
}

/** What is on its way to this computer, to speak and listen with. */
export interface Coming {
  /** Of Piper's. */
  voice: { voice: string; percent: number } | null;
  /** The last try left some voices without coming. */
  failed: boolean;
  /** A model to hear with. */
  whisper: boolean;
}

export interface Standing {
  now(): Promise<Coming>;
  onChange: Told<Coming>;
  /** Tries again the voices that did not come. */
  again(): Promise<void>;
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

/** Hours of the day, 0 to 23: from `from` until `to`, which may be the next day's. */
export interface BreakNotice {
  on: boolean;
  from: number;
  to: number;
}

/** A computer's own notice that a break ended, also with the page closed. */
export interface Breaks {
  /** `null`: the student went on. */
  tell(rest: Break | null): void;
  /** `null` where it would never show. */
  notice(): Promise<BreakNotice | null>;
  setNotice(notice: BreakNotice): Promise<void>;
  onNotice: Told<BreakNotice>;
}

/** All the student has in studyAid. */
export interface OwnData {
  /** A copy of it, in a file; `false`: they did not want it after all. */
  copy(): Promise<boolean>;
  /** Deletes it, there and here. `confirm`: what the server asks them to write (`AccountInfo`). */
  remove(confirm: string): Promise<void>;
}

export interface Platform {
  server: Server;
  saving: Saving;
  microphone: Microphone;
  recordings: Recordings;
  /** Of a client that is a computer: what it can already do, as what any other can, the server says (`Status.can`). */
  standing?: Standing;
  openLink(url: string): void;
  /** Where the person mends what only they can. Absent, the screen only says it. */
  openSettings?(section: "account" | "system" | "voice"): void;
  data: OwnData;
  /** Of a client that is a computer. */
  breaks?: Breaks;
  /** Of a client that is no computer itself. While `on`, no computer of the student's can work: what changes something is
   * refused with `held`, but for what goes `always`. It is on until it is told. */
  hold?(on: boolean): void;
  /** Of one whose session is ended from these screens. */
  signOut?(): Promise<void>;
}

export let platform: Platform;
export const start = (its: Platform) => {
  platform = its;
  openLinksWith(its.openLink);
};
