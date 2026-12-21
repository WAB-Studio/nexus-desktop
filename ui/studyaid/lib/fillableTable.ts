// A Markdown table the statement leaves for the student to fill: an empty body cell, or `___` inside one, is a blank.
// The web draws an input per blank and writes the filled table back as a Markdown table: saved as the answer of the
// part whose statement it is in, or as the student's work on the README (and read back from there).
//
// Pure logic: no React, no DOM.

/** A body cell: the fixed text around its blanks. `n` blanks give `n + 1` parts; a cell without blanks has one. */
export type Cell = string[];

export interface TableModel {
  header: string[];
  rows: Cell[][];
  /** How many blanks the table has; 0: a normal table. */
  blanks: number;
}

const BLANK = /_{3,}/;

/** The model of a table from its cells' text (header row, then the body rows). */
export function tableModel(header: readonly string[], body: readonly (readonly string[])[]): TableModel {
  let blanks = 0;
  const rows = body.map((row) =>
    row.map((text): Cell => {
      const t = text.trim();
      const parts = t === "" ? ["", ""] : t.split(BLANK);
      blanks += parts.length - 1;
      return parts;
    }),
  );
  return { header: header.map((h) => h.trim()), rows, blanks };
}

/** Where each blank's value goes: `values[row][cell][blank]`. */
export type Values = string[][][];

export const emptyValues = (m: TableModel): Values => m.rows.map((row) => row.map((cell) => cell.slice(1).map(() => "")));

/** A value as one Markdown table cell: one line, `|` escaped. */
const inCell = (s: string) => s.replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim();

/** The table with the student's values in its blanks, as Markdown. */
export function filledMarkdown(m: TableModel, values: Values): string {
  const line = (cells: readonly string[]) => `| ${cells.map((c) => c || " ").join(" | ")} |`;
  const body = m.rows.map((row, r) =>
    line(row.map((parts, c) => inCell(parts.map((p, b) => (b === 0 ? p : `${values[r]?.[c]?.[b - 1] ?? ""}${p}`)).join("")))),
  );
  return [line(m.header.map(inCell)), line(m.header.map(() => "---")), ...body].join("\n");
}

/** Whether the student wrote something in any blank. */
export const anyFilled = (values: Values) => values.some((row) => row.some((cell) => cell.some((v) => v.trim() !== "")));

/** A cell's text as a cell of filledMarkdown, read back: one line, trimmed. */
const asRead = (s: string) => inCell(s).replace(/\\\|/g, "|");

/** The cells of a Markdown table row: split on the `|` that are not escaped, each cell trimmed and unescaped. */
function rowCells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

const DELIMITER = /^\|?(\s*:?-{3,}:?\s*\|)*\s*:?-{3,}:?\s*\|?$/;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a part's saved answer is only Markdown tables, or empty: what tables that are the part's answer write there. */
export const onlyTables = (text: string) => text.split("\n").every((l) => !l.trim() || l.trim().startsWith("|"));

/**
 * The values of `m`'s blanks as filledMarkdown wrote them in `text`, which may hold other tables too: the one with
 * `m`'s header, rows and fixed text around the blanks. Null when none is. A value comes back on one line, trimmed.
 */
export function readFilled(m: TableModel, text: string): Values | null {
  const blocks: string[][] = [];
  let open = false;
  for (const line of text.split("\n")) {
    const row = line.trim().startsWith("|");
    if (row && !open) blocks.push([]);
    if (row) blocks.at(-1)!.push(line);
    open = row;
  }
  const header = m.header.map(asRead);
  const patterns = m.rows.map((row) => row.map((parts) => new RegExp(`^${parts.map((p) => escapeRegExp(asRead(p))).join("(.*?)")}$`, "s")));
  for (const lines of blocks) {
    const [head, ...body] = lines.filter((l) => !DELIMITER.test(l.trim())).map(rowCells);
    if (head?.length !== header.length || head.some((h, i) => h !== header[i]) || body.length !== m.rows.length) continue;
    const values = body.map((cells, r) =>
      cells.length === m.rows[r]!.length ? cells.map((cell, c) => patterns[r]![c]!.exec(cell)?.slice(1).map((v) => v.trim()) ?? null) : [null],
    );
    if (values.every((row) => row.every((cell) => cell !== null))) return values as Values;
  }
  return null;
}

/** A short stable key for a table's draft. */
export function tableKey(m: TableModel): string {
  const s = JSON.stringify([m.header, m.rows]);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
