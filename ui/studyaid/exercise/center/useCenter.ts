// The centre's tabs. With an editor they are remembered, and come back once it is known which files still exist; without
// one, the screen opens where the student works once they worked in it, and on Start here before.
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ExerciseDetail, FileContent } from "studyaid-client/api";
import { INTERNAL_FILES } from "studyaid-client/test-files";
import type { View } from "studyaid-client/views";
import { useOpening } from "../../../common/Opening";
import { useLogTab } from "../../activityLog";
import { api, keys } from "../../data/client";
import { activate, activeFile, closeTab, mainTab, moveTab, openTab, restoreTabs, solutionTab, type CenterTabs } from "../../lib/centerTabs";
import type { Center } from "../contracts";

const remembered = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};

const REMEMBERED = "studyaid.tabs.";

/** The student deleted their data: their exercises are no more. */
export const forgetTabs = () => Object.keys(localStorage).forEach((key) => key.startsWith(REMEMBERED) && localStorage.removeItem(key));

export function useCenter(detail: ExerciseDetail, view: View) {
  const { exercise, learn } = detail;
  const { id } = exercise;
  const editor = view.includes("editor");
  const key = REMEMBERED + id;
  // The problem has just appeared after its lesson: it goes first, whatever was open before.
  const justLearned = learn.order === "learn" && learn.phase === "solve" && !learn.attempted;
  const [initial] = useState<CenterTabs>(() => {
    const worked = exercise.status === "in_progress" && detail.activeSeconds > 0;
    return { files: [], active: !editor && worked && !justLearned ? mainTab(view) : "start-here" };
  });
  const [kept, setTabs] = useState<CenterTabs | null>(editor ? null : initial);
  const tree = useQuery({ queryKey: keys.tree(id), queryFn: () => api.tree(id), enabled: editor });
  useOpening(!kept && !tree.error);
  const existing = useMemo(() => tree.data?.flatMap(({ type, path }) => (type === "file" && !INTERNAL_FILES.has(path) ? [path] : [])), [tree.data]);
  if (!kept && existing) {
    const restored = restoreTabs(remembered(key), view, new Set(existing), initial);
    setTabs(justLearned ? { ...restored, active: initial.active } : restored);
  }
  useEffect(() => {
    // The solution's files don't come back after a reload.
    if (editor && kept) localStorage.setItem(key, JSON.stringify({ ...kept, files: kept.files.filter(({ source }) => source === "exercise") }));
  }, [editor, kept, key]);

  const tabs = kept ?? initial;
  useLogTab("center", tabs.active);
  const [solution, setSolution] = useState<FileContent[] | null>(null);
  const center = useMemo<Center>(() => {
    const change = (next: (tabs: CenterTabs) => CenterTabs) => setTabs((now) => next(now ?? initial));
    return {
      tabs,
      solution,
      show: (tab) => change((now) => activate(now, tab)),
      work: () => change((now) => (existing?.[0] ? openTab(now, now.files[0] ?? { source: "exercise", path: existing[0] }) : activate(now, mainTab(view)))),
      open: (file) => change((now) => openTab(now, file)),
      close: (tab) => change((now) => closeTab(now, tab)),
      move: (tab, to) => change((now) => moveTab(now, tab, to)),
    };
  }, [tabs, solution, initial, existing, view]);

  /** The solution came: its tab to the front or, in the editor, the solution of the file on screen, else its first. */
  const showSolution = useCallback(
    (files: FileContent[]) => {
      setSolution(files);
      const tab = solutionTab(view);
      const path = (files.find(({ path }) => path === activeFile(center.tabs)?.path) ?? files[0])?.path;
      if (tab) center.show(tab);
      else if (path) center.open({ source: "solution", path });
    },
    [view, center],
  );
  return { center, showSolution };
}
