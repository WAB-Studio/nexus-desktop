// A unified git diff (diff.patch) as files → hunks → lines, with the line
// numbers of both sides. Comments are anchored to the new-file number.

export interface DiffLine {
  type: "add" | "del" | "ctx";
  /** Line number in the old file; null on an added line. */
  oldNo: number | null;
  /** Line number in the new file (the one comments use); null on a deleted line. */
  newNo: number | null;
  text: string;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  /** The new path (the old one when the file was deleted). */
  path: string;
  hunks: DiffHunk[];
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

const stripPrefix = (p: string) => p.replace(/^[ab]\//, "");

export function parseDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let oldLeft = 0;
  let newLeft = 0;

  for (const line of patch.replace(/\r\n/g, "\n").split("\n")) {
    // Inside a hunk the counts decide where it ends, so a deleted "-- x" is not read as a header.
    if (hunk && (oldLeft > 0 || newLeft > 0)) {
      const c = line[0];
      if (c === "+") {
        hunk.lines.push({ type: "add", oldNo: null, newNo: newNo++, text: line.slice(1) });
        newLeft--;
        continue;
      }
      if (c === "-") {
        hunk.lines.push({ type: "del", oldNo: oldNo++, newNo: null, text: line.slice(1) });
        oldLeft--;
        continue;
      }
      if (c === " " || line === "") {
        hunk.lines.push({ type: "ctx", oldNo: oldNo++, newNo: newNo++, text: line.slice(1) });
        oldLeft--;
        newLeft--;
        continue;
      }
      if (c === "\\") continue;
    }
    if (line.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      file = { path: m?.[2] ?? "", hunks: [] };
      files.push(file);
      hunk = null;
    } else if (line.startsWith("+++ ") && file && !hunk) {
      const to = line.slice(4).trim();
      if (to !== "/dev/null") file.path = stripPrefix(to);
    } else if (line.startsWith("--- ") && file && !hunk) {
      const from = line.slice(4).trim();
      if (!file.path && from !== "/dev/null") file.path = stripPrefix(from);
    } else if (file) {
      const m = HUNK.exec(line);
      if (m) {
        oldNo = Number(m[1]);
        oldLeft = m[2] === undefined ? 1 : Number(m[2]);
        newNo = Number(m[3]);
        newLeft = m[4] === undefined ? 1 : Number(m[4]);
        hunk = { header: line, lines: [] };
        file.hunks.push(hunk);
      }
    }
  }
  return files;
}

/** Lines added and deleted in a file. */
export function patchStat(file: DiffFile): { add: number; del: number } {
  const lines = file.hunks.flatMap((h) => h.lines);
  return { add: lines.filter((l) => l.type === "add").length, del: lines.filter((l) => l.type === "del").length };
}
