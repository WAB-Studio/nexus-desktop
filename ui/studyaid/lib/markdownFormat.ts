// The formatting buttons of a Markdown text box (bold, a list, a suggested change…), as code hosts have
// them: each one changes the text around the selection and says what to select afterwards.

export type Format = "heading" | "bold" | "italic" | "quote" | "code" | "link" | "bullets" | "numbers" | "tasks";

export interface Edit {
  text: string;
  /** The selection after the change. */
  start: number;
  end: number;
}

const WRAPS: Partial<Record<Format, string>> = { bold: "**", italic: "_" };
const PREFIXES: Partial<Record<Format, (i: number) => string>> = {
  heading: () => "### ",
  quote: () => "> ",
  bullets: () => "- ",
  numbers: (i) => `${i + 1}. `,
  tasks: () => "- [ ] ",
};

/** Applies a format to the selection [start, end) of `text`. */
export function applyFormat(text: string, start: number, end: number, format: Format): Edit {
  const selected = text.slice(start, end);
  const wrap = WRAPS[format];
  if (wrap) return surround(text, start, end, wrap, wrap);
  if (format === "code") return selected.includes("\n") ? block(text, start, end, "```", selected) : surround(text, start, end, "`", "`");
  if (format === "link") {
    const label = `[${selected}](`;
    const next = text.slice(0, start) + label + "url)" + text.slice(end);
    // An empty selection leaves the cursor in the brackets; otherwise «url» is selected, to replace.
    return selected ? { text: next, start: start + label.length, end: start + label.length + 3 } : { text: next, start: start + 1, end: start + 1 };
  }
  const prefix = PREFIXES[format]!;
  // Whole lines: from the start of the first selected line to the end of the last one.
  const from = text.lastIndexOf("\n", start - 1) + 1;
  const lines = text.slice(from, end).split("\n");
  const body = lines.map((l, i) => prefix(i) + l).join("\n");
  return { text: text.slice(0, from) + body + text.slice(end), start: from, end: from + body.length };
}

/** A suggested change for the commented line: a ```suggestion block with its code, to edit, on its own lines. */
export function insertSuggestion(text: string, start: number, end: number, code: string): Edit {
  return block(text, start, end, "```suggestion", code);
}

function surround(text: string, start: number, end: number, before: string, after: string): Edit {
  const next = text.slice(0, start) + before + text.slice(start, end) + after + text.slice(end);
  return { text: next, start: start + before.length, end: end + before.length };
}

/** A fenced block replacing the selection, with blank-line breaks so it never joins the text around it. */
function block(text: string, start: number, end: number, fence: string, body: string): Edit {
  const lead = start === 0 || text[start - 1] === "\n" ? "" : "\n";
  const tail = end === text.length || text[end] === "\n" ? "" : "\n";
  const open = `${lead}${fence}\n`;
  const next = text.slice(0, start) + open + body + "\n```" + tail + text.slice(end);
  return { text: next, start: start + open.length, end: start + open.length + body.length };
}
