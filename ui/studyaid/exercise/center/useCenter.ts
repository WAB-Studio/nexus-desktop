// The centre's tabs. An exercise opens on Start here until the student has answered something of it, and then where they
// work: with an editor, on the file they had open, once it is known which still exist.
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileContent } from "studyaid-client/api";
import { INTERNAL_FILES } from "studyaid-client/test-files";
import type { View } from "studyaid-client/views";
import { useOpening } from "../../../common/Opening";
import { useLogTab } from "../../activityLog";
import { api, keys } from "../../data/client";
import { activate, activeFile, closeTab, moveTab, openTab, restoreTabs, solutionTab, START, toWork, type CenterTabs } from "../../lib/centerTabs";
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

export function useCenter(id: string, view: View, answered: boolean) {
  const editor = view.includes("editor");
  const key = REMEMBERED + id;
  const [kept, setTabs] = useState<CenterTabs | null>(null);
  const tree = useQuery({ queryKey: keys.tree(id), queryFn: () => api.tree(id), enabled: editor });
  useOpening(!kept && !tree.error);
  const existing = useMemo(
    () => (editor ? tree.data?.flatMap(({ type, path }) => (type === "file" && !INTERNAL_FILES.has(path) ? [path] : [])) : []),
    [editor, tree.data],
  );
  if (!kept && existing) {
    const open = restoreTabs(remembered(key), existing);
    setTabs(answered ? toWork(open, view, existing) : activate(open, START.active));
  }
  useEffect(() => {
    if (kept && activeFile(kept)) localStorage.setItem(key, JSON.stringify(kept));
  }, [kept, key]);

  const tabs = kept ?? START;
  useLogTab("center", tabs.active);
  const [solution, setSolution] = useState<FileContent[] | null>(null);
  const center = useMemo<Center>(() => {
    const change = (next: (tabs: CenterTabs) => CenterTabs) => setTabs((now) => next(now ?? START));
    return {
      tabs,
      solution,
      show: (tab) => change((now) => activate(now, tab)),
      work: () => change((now) => toWork(now, view, existing ?? [])),
      open: (file) => change((now) => openTab(now, file)),
      close: (tab) => change((now) => closeTab(now, tab)),
      move: (tab, to) => change((now) => moveTab(now, tab, to)),
    };
  }, [tabs, solution, existing, view]);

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
