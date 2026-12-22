import { lazy, Suspense, type ReactNode } from "react";
import { Skeleton } from "../Skeleton";

export type CodeLanguage =
  | "cpp"
  | "java"
  | "javascript"
  | "json"
  | "markdown"
  | "plaintext"
  | "python"
  | "ruby"
  | "shell"
  | "typescript"
  | "xml"
  | "yaml";

export interface CodeFile {
  /** Where it is among the others, as they import it: `src/cart.ts`. */
  path: string;
  /** What it says when it is opened. Give back what `onChange` gave, or leave this as it was: any other text later
   * replaces what is in the editor, as an edit one can undo. */
  text: string;
  /** Where the text comes from, for one that knows: it alone says when the text is another, whatever the text is. */
  version?: string | null;
  /** From the path's extension when absent. */
  language?: CodeLanguage;
  readOnly?: boolean;
  /** One per line of `text`, for a diff: what the gutter says instead of the line's number, and what the line is. */
  lines?: { number: string; mark?: "added" | "removed" | "header" }[];
}

export interface CodeSelection {
  path: string;
  language: string;
  text: string;
  from: number;
  to: number;
}

export interface CodeEditorProps {
  /** Its accessible name. */
  label: string;
  /** Read after the name: Tab writes, so this says that Esc, then Tab leaves. */
  hint: string;
  /** Files that know each other: a name in one is found in the rest. Each keeps its text, undo history, cursor and
   * scroll until it leaves this list or the editor leaves the page; hidden by `<Activity>`, it is still on it. */
  files: CodeFile[];
  /** The one on screen; none, an empty editor. */
  path: string | null;
  /** At every edit. A rename (F2) edits files that are not on screen too. */
  onChange?: (path: string, text: string) => void;
  /** «Go to definition» led to another file: show it, and the cursor goes to the definition. */
  onOpen?: (path: string) => void;
  /** What can be done with the selected code, in the context menu and on Ctrl+Shift+A. */
  onSelection?: { label: string; run: (selection: CodeSelection) => void };
  /** What shows under lines of the file on screen (a review's comments), and how one is started: the gutter's «+», or
   * Enter in a read-only file. */
  notes?: {
    under: { key: string; line: number; content: ReactNode }[];
    add?: { label: string; can?: (line: number) => boolean; run: (line: number) => void };
  };
  /** As tall as its code, for a page that scrolls; otherwise it fills its container. */
  grow?: boolean;
}

const Editor = lazy(() => import("./Editor"));

/** The app's code editor. Monaco loads when the first one shows. */
export const CodeEditor = (props: CodeEditorProps) => (
  <Suspense fallback={<Skeleton shape="lines" />}>
    <Editor {...props} />
  </Suspense>
);
