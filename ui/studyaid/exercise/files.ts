// The exercise's files as its parts read and write them. An edit is on screen everywhere at once and is kept and
// sent by the platform (data/saves.ts): no part has a timer, a «save» or anything to lose of its own.
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "sonner";
import { keys } from "../data/client";
import { follow } from "../data/follow";
import { editFile, openFile } from "../data/saves";
import i18n from "../i18n";
import { platform, type OpenedFile, type UnsavedFile } from "../platform";
import { useExercise } from "./contracts";

/** A file as the student left it. For several at once, `useQueries`. */
export const fileQuery = (exerciseId: string, path: string) =>
  queryOptions({ queryKey: keys.file(exerciseId, path), queryFn: () => openFile({ exerciseId, path }) });

/** Writes files of the exercise, whole: `edit(path, content)`, at every change. */
export function useEdit() {
  const { exercise } = useExercise().detail;
  const queries = useQueryClient();
  return useCallback(
    (path: string, content: string) => {
      const { queryKey } = fileQuery(exercise.id, path);
      // One being read would land over what was just written.
      void queries.cancelQueries({ queryKey, exact: true });
      const opened = queries.getQueryData(queryKey);
      const file: OpenedFile = { version: opened?.version ?? null, content };
      queries.setQueryData(queryKey, file);
      editFile({ exerciseId: exercise.id, path, ...file, content }).catch((error: Error) =>
        toast.error(i18n.t("autosave.failed", { ns: "exercise", path, message: error.message }), { id: "studyaid-edit" }),
      );
    },
    [queries, exercise.id],
  );
}

/** One file. `text` is `undefined` until it is read, and empty when there is none yet. `edit` takes the whole text, at
 * every change. The text may also change from outside: another computer saved the file, or the student chose that one.
 * `version` changes only then, so it is the `key` of what keeps a copy of its own. */
export function useFile(path: string) {
  const { exercise } = useExercise().detail;
  const file = fileQuery(exercise.id, path);
  const { data: told, error, refetch } = useQuery(file);
  // The query tells of a change a moment later: a box would show its old text meanwhile, and lose the cursor's place.
  const data = useQueryClient().getQueryData(file.queryKey) ?? told;
  const [, show] = useReducer((times: number) => times + 1, 0);
  const write = useEdit();
  const edit = useCallback(
    (text: string) => {
      write(path, text);
      show();
    },
    [write, path],
  );
  return { text: data && (data.content ?? ""), version: data?.version, error: data ? null : error, refetch, edit };
}

/**
 * A JSON file (work.json) as a value. `parse` keeps every key it doesn't know: the whole file is written back. The value
 * and what is in it are the same objects until it changes. `invalid`, when the file can't be read: nothing is written
 * over it.
 */
export function useJsonFile<T>(path: string, parse: (raw: unknown) => T) {
  const { text, version, error, refetch, edit } = useFile(path);
  // What was written last, so its own text coming back is not parsed into other objects.
  const written = useRef<{ text: string; value: T }>(undefined);
  const { value, invalid } = useMemo(() => {
    if (text === undefined) return {};
    if (written.current?.text === text) return { value: written.current.value };
    try {
      return { value: parse(text.trim() ? JSON.parse(text) : {}) };
    } catch (error) {
      return { invalid: i18n.t("jsonFile.invalid", { ns: "exercise", path, message: (error as Error).message }) };
    }
  }, [text, parse, path]);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const update = useCallback(
    (change: (value: T) => T) => {
      if (latest.current === undefined) return;
      const value = change(latest.current);
      latest.current = value;
      // The server logs what changed line by line: it keeps this shape.
      written.current = { value, text: `${JSON.stringify(value, null, 2)}\n` };
      edit(written.current.text);
    },
    [edit],
  );
  return { value, version, update, error, invalid, refetch };
}

/** The edits that are not on the server, of an exercise or of all. */
export function useUnsavedFiles(exerciseId?: string) {
  const [files, setFiles] = useState<UnsavedFile[]>([]);
  useEffect(() => follow(platform.saving.unsaved, platform.saving.onUnsaved, setFiles), []);
  return useMemo(() => files.filter((file) => !exerciseId || file.exerciseId === exerciseId), [files, exerciseId]);
}
