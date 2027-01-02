// The student's files, from a page. An edit is kept in this browser, for its account alone, until the
// server has it: one request at a time for each file, made over the version it was opened at, and again by itself when it
// did not get there. As the core's (`modules/studyaid/saves.rs`).
import type { FileSaved, VersionedFile } from "studyaid-client/work-files";
import { url } from "../studyaid/data/server";
import type { Failure, FileOf, OpenedFile, Saving, Server, UnsavedFile } from "../studyaid/platform";

/** Of what is being typed, one save a second at most. */
const SAVE_MS = 1_000;
const RETRY_MS = 10_000;
const ALWAYS = { quiet: true, always: true };

/** What is their time's is apart (time.ts). */
type Files = Omit<Saving, "active" | "away" | "onTime">;

/** A file the page opened or wrote. */
interface Open extends FileOf {
  /** What the page's text comes from, and what the next save is made over: they part with the page's own saves. */
  version: string | null;
  base: string | null;
  /** What the server does not have. */
  edit?: { content: string; state: UnsavedFile["state"]; error?: Failure };
}

const keyOf = ({ exerciseId, path }: FileOf) => `${exerciseId}/${path}`;
const addressOf = ({ exerciseId, path }: FileOf) => url`/api/exercises/${exerciseId}/files/${path.split("/")}`;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function webFiles(request: Server["request"], person: string): Files & { forget(): void } {
  const store = `studyaid.unsent.${person}`;
  const files = new Map<string, Open>();
  for (const file of JSON.parse(localStorage.getItem(store) ?? "[]") as Open[]) files.set(keyOf(file), file);
  const sending = new Map<string, Promise<void>>();
  const listeners = new Set<(files: UnsavedFile[]) => void>();

  const unsent = () => [...files.values()].filter((file) => file.edit);
  const unsaved = (): UnsavedFile[] => unsent().map(({ exerciseId, path, edit }) => ({ exerciseId, path, state: edit!.state, error: edit!.error }));
  const changed = () => {
    try {
      localStorage.setItem(store, JSON.stringify(unsent()));
    } catch {
      // No room in this browser: it is sent all the same.
    }
    const list = unsaved();
    listeners.forEach((tell) => tell(list));
  };

  const read = (file: FileOf) =>
    request<VersionedFile>("GET", addressOf(file)).catch((error: Failure) => {
      if (error.detail?.status === 404) return null;
      throw error;
    });

  /** Sends the newest until the server has it, or says why not. */
  async function save(file: Open) {
    for (let edit = file.edit; edit && ["waiting", "retrying"].includes(edit.state); edit = file.edit) {
      try {
        const body = { content: edit.content, base: file.base };
        file.base = (await request<FileSaved>("PUT", addressOf(file), body, ALWAYS)).version;
        if (file.edit === edit) file.edit = undefined;
      } catch (error) {
        const { code, detail } = error as Failure;
        const conflict = detail?.status === 409;
        if (file.edit !== edit && code === "refused" && !conflict) continue;
        file.edit = conflict ? { ...file.edit!, state: "conflict", error: undefined } : { ...file.edit!, state: code === "refused" ? "refused" : "retrying", error: error as Failure };
        return;
      } finally {
        changed();
      }
    }
  }
  /** One at a time for each file. */
  const send = (file: Open) => {
    const key = keyOf(file);
    const already = sending.get(key);
    if (already) return already;
    const run = save(file).finally(() => sending.delete(key));
    sending.set(key, run);
    return run;
  };
  const retry = () => unsent().forEach((file) => file.edit!.state === "retrying" && void send(file));
  setInterval(retry, RETRY_MS);
  window.addEventListener("online", retry);
  // What an earlier page left.
  unsent().forEach((file) => void send(file));

  async function open(name: FileOf): Promise<OpenedFile> {
    const before = files.get(keyOf(name));
    if (before?.edit) return { content: before.edit.content, version: before.version };
    const now = await read(name);
    // Written while it was read.
    const file = files.get(keyOf(name));
    if (file?.edit) return { content: file.edit.content, version: file.version };
    const base = now?.version ?? null;
    // The page's own save is not another text.
    const version = file && file.base === base ? file.version : base;
    files.set(keyOf(name), { exerciseId: name.exerciseId, path: name.path, version, base });
    return { content: now?.content ?? null, version };
  }

  return {
    async edit({ content, version, ...name }) {
      const key = keyOf(name);
      let file = files.get(key);
      if (!file || file.version !== version) files.set(key, (file = { ...name, version, base: version, edit: file?.edit }));
      // The student still has to choose.
      file.edit = { content, state: file.edit?.state === "conflict" ? "conflict" : "waiting" };
      changed();
      void sleep(SAVE_MS).then(() => send(file));
    },
    open,
    async flush(exerciseId) {
      const mine = unsent().filter((file) => file.exerciseId === exerciseId);
      for (const { edit } of mine) if (edit!.state === "refused") edit!.state = "retrying";
      await Promise.all(mine.map(send));
      const left = mine.find((file) => file.edit)?.edit;
      if (left) throw left.error ?? ({ code: "failed" } satisfies Failure);
    },
    async conflict(name) {
      const theirs = await read(name);
      return { mine: files.get(keyOf(name))?.edit?.content ?? "", theirs: theirs?.content ?? "" };
    },
    async resolve(name, keep) {
      const file = files.get(keyOf(name));
      if (keep === "theirs" || !file?.edit) {
        if (file) files.delete(keyOf(name));
        changed();
        return file?.edit?.state === "refused" ? { content: null, version: null } : open(name);
      }
      file.base = (await read(name))?.version ?? null;
      file.edit = { content: file.edit.content, state: "waiting" };
      await send(file);
      const { edit } = file;
      if (edit?.error) throw edit.error;
      return open(name);
    },
    /** They deleted all they had. */
    forget() {
      files.clear();
      changed();
    },
    unsaved: async () => unsaved(),
    onUnsaved: async (handler) => {
      listeners.add(handler);
      return () => void listeners.delete(handler);
    },
  };
}
