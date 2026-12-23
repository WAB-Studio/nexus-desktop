// Center tab bar state, without React. The tabs come from the exercise's view
// (studyaid-client/views); the editor expands to one tab per open file (exercise
// or read-only solution files), opened, closed and reordered by the user, as in VS Code.

import { TABS, type Tab, type View } from "studyaid-client/views";

export interface OpenFile {
  source: "exercise" | "solution";
  path: string;
}

/** A tab of the view, or a file tab key (`fileKey`). */
export type TabKey = string;

export interface CenterTabs {
  files: OpenFile[];
  active: TabKey;
}

export const fileKey = (f: OpenFile): TabKey => `${f.source}:${f.path}`;

/** Only on screen once the solution is open. A tab this version doesn't know is not. */
const isAfterSolution = (key: TabKey) => key in TABS && !!TABS[key as Tab].afterSolution;

/** The tabs on screen now. */
export const shownTabs = (view: View, solutionOpen: boolean) => view.filter((tab) => solutionOpen || !isAfterSolution(tab));

/** The one that appears with the solution; none with an editor, which opens its files. */
export const solutionTab = (view: View) => view.find(isAfterSolution);

/** A tab of `view` that is always on screen (not the editor, which is its files, nor one shown after the solution). */
const isFixedTab = (view: View, key: TabKey): key is Tab => key !== "editor" && view.includes(key as Tab) && !isAfterSolution(key);

/** Where the student works: the first fixed tab after "Start here". */
export const mainTab = (view: View): Tab => view.find((t) => t !== "start-here" && isFixedTab(view, t)) ?? "start-here";

export function activeFile(tabs: CenterTabs): OpenFile | null {
  return tabs.files.find((f) => fileKey(f) === tabs.active) ?? null;
}

/** Opens `f` at the end, or activates its tab if it is already open. */
export function openTab(tabs: CenterTabs, f: OpenFile): CenterTabs {
  const key = fileKey(f);
  const files = tabs.files.some((t) => fileKey(t) === key) ? tabs.files : [...tabs.files, f];
  return { files, active: key };
}

export function activate(tabs: CenterTabs, key: TabKey): CenterTabs {
  return { ...tabs, active: key };
}

/** Closing the active file activates its right neighbour, else the left one, else "Start here". */
export function closeTab(tabs: CenterTabs, key: TabKey): CenterTabs {
  const i = tabs.files.findIndex((f) => fileKey(f) === key);
  if (i < 0) return tabs;
  const files = tabs.files.filter((_, j) => j !== i);
  if (tabs.active !== key) return { files, active: tabs.active };
  const next = files[i] ?? files[i - 1];
  return { files, active: next ? fileKey(next) : "start-here" };
}

/** Moves the tab `from` to where `to` is (drag and drop). */
export function moveTab(tabs: CenterTabs, from: TabKey, to: TabKey): CenterTabs {
  const i = tabs.files.findIndex((f) => fileKey(f) === from);
  const j = tabs.files.findIndex((f) => fileKey(f) === to);
  if (i < 0 || j < 0 || i === j) return tabs;
  const files = [...tabs.files];
  files.splice(j, 0, ...files.splice(i, 1));
  return { ...tabs, files };
}

/**
 * Rebuilds saved tabs for `view`, keeping only exercise files that still exist
 * (solution files and the tabs shown after the solution are not loaded after a
 * reload). Falls back to `fallback` when nothing was saved or it is unreadable.
 */
export function restoreTabs(saved: unknown, view: View, existing: ReadonlySet<string>, fallback: CenterTabs): CenterTabs {
  const s = saved as Partial<CenterTabs> | null;
  if (!s || !Array.isArray(s.files) || typeof s.active !== "string") {
    return { ...fallback, files: fallback.files.filter((f) => existing.has(f.path)) };
  }
  const files = view.includes("editor")
    ? s.files.filter((f): f is OpenFile => f?.source === "exercise" && typeof f.path === "string" && existing.has(f.path))
    : [];
  const restored = { files, active: s.active };
  return isFixedTab(view, s.active) || activeFile(restored) ? restored : { files, active: fallback.active };
}
