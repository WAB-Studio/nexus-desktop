// The student's files and their active time: the only door to `commands/studyaid_saves.rs`. The core owns both: an edit
// reaches it as it is made, and it keeps it, sends it and tries again by itself, also with the window closed or after
// Nexus starts again. The page only hands over what is written and shows what has not arrived.
import { listen } from "@tauri-apps/api/event";
import { call, failure, type Failure } from "./studyaid";

export interface FileOf {
  exerciseId: string;
  path: string;
}

/** A file as the student left it: with what the core has not sent yet, else as the server has it. */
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
 * itself. `refused`: the server does not take it. `conflict`: another computer saved the file, and the student chooses. */
export interface UnsavedFile extends FileOf {
  state: "waiting" | "retrying" | "refused" | "conflict";
  /** Why, with `retrying` and `refused`. */
  error?: Failure;
}

/** Sent at every letter: only a failure is in the journey. */
const quietly = <T>(command: string, args: Record<string, unknown> = {}) => call<T>(command, args, { name: command, quiet: true });

const keyOf = ({ exerciseId, path }: FileOf) => `${exerciseId}/${path}`;

/** The newest edit of each file that the core does not have. */
const unhanded = new Map<string, Edit>();
const handing = new Map<string, Promise<void>>();

/** One at a time per file, always the newest: commands sent together could arrive in another order. */
function hand(key: string): Promise<void> {
  const already = handing.get(key);
  if (already) return already;
  const run = (async () => {
    for (let edit = unhanded.get(key); edit; edit = unhanded.get(key)) {
      await quietly<void>("studyaid_edit_file", { edit });
      if (unhanded.get(key) === edit) unhanded.delete(key);
    }
  })().finally(() => handing.delete(key));
  handing.set(key, run);
  return run;
}

const handOver = (mine: (edit: Edit) => boolean) =>
  Promise.all([...unhanded].filter(([, edit]) => mine(edit)).map(([key]) => hand(key)));

/** Hands an edit over; it rejects when the core could not take it, and it is handed over again with the next one or a
 * `flushWork`. */
export function editFile(edit: Edit) {
  unhanded.set(keyOf(edit), edit);
  return hand(keyOf(edit));
}

export async function openFile(file: FileOf) {
  // Read before an edit arrives, it would bring back what the edit changed.
  await handOver((edit) => keyOf(edit) === keyOf(file)).catch(() => {});
  return quietly<OpenedFile>("studyaid_open_file", { file });
}

/** Sends now what is left of an exercise: its files and its active time. It resolves once the server has every file and
 * rejects with why one is not there, so nothing goes on over older work. */
export async function flushWork(exerciseId: string) {
  await handOver((edit) => edit.exerciseId === exerciseId);
  await call<void>("studyaid_flush_work", { exerciseId });
}

/** Both sides of a conflict. */
export const fileConflict = (file: FileOf) => call<{ mine: string; theirs: string }>("studyaid_file_conflict", { file });

/** Ends a conflict: `mine` is saved over the other computer's, `theirs` drops this one's. It answers the file as it is now. */
export const resolveFile = (file: FileOf, keep: "mine" | "theirs") =>
  call<OpenedFile>("studyaid_resolve_file", { file, keep });

/** Every edit that is not on the server, of every exercise, those from before Nexus started included. */
export const unsavedFiles = () => quietly<UnsavedFile[]>("studyaid_unsaved_files");

/** The whole list, each time it changes. */
export const onUnsavedFiles = (handler: (files: UnsavedFile[]) => void) =>
  listen<UnsavedFile[]>("studyaid-unsaved-files", (event) => handler(event.payload));

export const unsavedError = ({ error }: UnsavedFile) => (error ? failure(error) : null);

/** The exercise's active time: `seconds` up to `since`, and running from then on; `null` while the student is away. */
export interface ActiveTime {
  exerciseId: string;
  seconds: number;
  since: number | null;
}

/** The student is at the exercise now: it counts from here until `reportAway`, or three minutes after the last report.
 * `recorded`: the seconds the page knows the server has. */
export const reportActive = (exerciseId: string, recorded: number) =>
  quietly<void>("studyaid_active", { exerciseId, recorded });

export const reportAway = (exerciseId: string) => quietly<void>("studyaid_away", { exerciseId });

/** When it starts, stops, or the server answers another total. */
export const onActiveTime = (handler: (time: ActiveTime) => void) =>
  listen<ActiveTime>("studyaid-active-time", (event) => handler(event.payload));
