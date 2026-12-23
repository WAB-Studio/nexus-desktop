// The editor: a tab per open file, the student's or, once they asked for it, the solution's, which is only to read. The
// solution has an editor of its own: a definition looked for in the student's code is never found in it.
import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { INTERNAL_FILES, isManaged } from "studyaid-client/test-files";
import type { OpenedFile } from "../../../api/studyaidSaves";
import { CodeEditor, type CodeFile } from "../../../common/code/CodeEditor";
import { languageOf } from "../../../common/code/languageOf";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { api, keys } from "../../data/client";
import { activeFile, fileKey, type OpenFile } from "../../lib/centerTabs";
import { useExercise, useTutor } from "../contracts";
import { fileQuery, useEdit } from "../files";
import "./editor.css";

export default function EditorTab() {
  const { tabs, solution } = useExercise().center;
  // On another tab it keeps the last file it showed, or the last one open: coming back moves nothing.
  const [last, setLast] = useState<OpenFile | null>(null);
  const lastOpen = tabs.files.find((file) => last && fileKey(file) === fileKey(last));
  const file = activeFile(tabs) ?? lastOpen ?? tabs.files.at(-1) ?? null;
  if (file && file !== last) setLast(file);
  const [own, ofSolution] = (["exercise", "solution"] as const).map((source) => (file?.source === source ? file.path : null));
  const solved = useMemo(() => solution?.map(({ path, content }): CodeFile => ({ path, text: content, readOnly: true })), [solution]);
  return (
    <>
      {last && <OwnCode path={own} />}
      {solved && <Code source="solution" files={solved} path={ofSolution} />}
    </>
  );
}

/** The student's files. All that have code are read with the first one opened: a name is defined in any of them. */
function OwnCode({ path }: { path: string | null }) {
  const { detail, closed, center } = useExercise();
  const { id } = detail.exercise;
  const { files: open } = center.tabs;
  const tree = useQuery({ queryKey: keys.tree(id), queryFn: () => api.tree(id) }).data;
  const paths = useMemo(() => {
    const code = (tree ?? []).filter(({ type, path }) => type === "file" && !INTERNAL_FILES.has(path) && languageOf(path) !== "plaintext");
    return [...new Set([...open.filter(({ source }) => source === "exercise"), ...code].map(({ path }) => path))];
  }, [tree, open]);
  const combine = useCallback(
    (read: UseQueryResult<OpenedFile>[]) => ({
      files: read.flatMap(({ data }, at): CodeFile[] =>
        data ? [{ path: paths[at], text: data.content ?? "", version: data.version, readOnly: closed || isManaged(paths[at]) }] : [],
      ),
      failed: read.flatMap(({ data, error, refetch }, at) => (error && !data ? [{ path: paths[at], error, refetch }] : [])),
    }),
    [paths, closed],
  );
  const { files, failed } = useQueries({ queries: paths.map((path) => fileQuery(id, path)), combine });
  const error = failed.find((file) => file.path === path);
  const read = files.some((file) => file.path === path);
  return (
    <>
      {error ? <LoadError message={error.error.message} onRetry={error.refetch} /> : path !== null && !read && <Skeleton shape="lines" />}
      <Code source="exercise" files={files} path={read ? path : null} onChange={useEdit()} />
    </>
  );
}

/** Hidden while it shows no file: it keeps what is in it. */
function Code(props: { source: OpenFile["source"]; files: CodeFile[]; path: string | null; onChange?: (path: string, text: string) => void }) {
  const { source, files, path, onChange } = props;
  const { t } = useTranslation("exercise");
  const { open } = useExercise().center;
  const { ask } = useTutor();
  const ofSolution = source === "solution";
  const readOnly = files.find((file) => file.path === path)?.readOnly;
  return (
    <div className="editor" hidden={path === null}>
      <CodeEditor
        label={ofSolution ? t("centerTabs.solutionFile", { path }) : (path ?? "")}
        hint={t(readOnly ? "pr.readOnly" : "editor.leaveHint")}
        files={files}
        path={path}
        onChange={onChange}
        onOpen={(path) => open({ source, path })}
        onSelection={{
          label: t("editor.askTutor"),
          run: ({ path, text, language, from, to }) => {
            const where = `${path}:${from === to ? from : `${from}-${to}`}`;
            ask({ text, source: ofSolution ? t("editor.solutionSource", { where }) : where, language });
          },
        }}
      />
    </div>
  );
}
