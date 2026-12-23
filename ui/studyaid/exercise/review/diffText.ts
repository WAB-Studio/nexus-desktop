import type { CodeFile } from "../../../common/code/CodeEditor";
import type { DiffFile } from "../../lib/patch";

type Lines = NonNullable<CodeFile["lines"]>;
const MARKS = { add: "added", del: "removed", ctx: undefined } as const;

/** A file of a change as one text for the code editor: each hunk's header, then its lines with both their numbers. */
export function diffText({ path, hunks }: DiffFile) {
  const numbers = hunks.flatMap(({ lines }) => lines.flatMap(({ oldNo, newNo }) => [oldNo ?? 0, newNo ?? 0]));
  const width = String(Math.max(0, ...numbers)).length;
  const padded = (number: number | null) => String(number ?? "").padStart(width, "\u00a0");
  const rows = hunks.flatMap(({ header, lines }) => [
    { text: header, line: { number: "", mark: "header" } as Lines[number], newNo: null },
    ...lines.map(({ type, text, oldNo, newNo }) => ({
      text,
      line: { number: `${padded(oldNo)}\u00a0${padded(newNo)}`, mark: MARKS[type] } as Lines[number],
      newNo,
    })),
  ]);
  return {
    file: { path, text: rows.map(({ text }) => text).join("\n"), lines: rows.map(({ line }) => line), readOnly: true } satisfies CodeFile,
    /** The line of the new file at one of the editor's (from 1); `null` for one it doesn't have. */
    newAt: (line: number) => rows[line - 1]?.newNo ?? null,
    /** The editor's line of one of the new file's; 0 when the change doesn't show it. */
    rowOf: (line: number) => rows.findIndex(({ newNo }) => newNo === line) + 1,
    codeAt: (row: number) => rows[row - 1].text,
  };
}
