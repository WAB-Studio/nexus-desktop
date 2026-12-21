// Line and word diffs (longest common subsequence) to show what a proposal changes:
// what was there before and what will be there after.

export type Piece = { type: "same" | "add" | "del"; text: string };

function lcsDiff(a: string[], b: string[]): Piece[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j]: length of the common subsequence of a[i..] and b[j..].
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: Piece[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ type: "del", text: a[i++]! });
    else out.push({ type: "add", text: b[j++]! });
  }
  while (i < n) out.push({ type: "del", text: a[i++]! });
  while (j < m) out.push({ type: "add", text: b[j++]! });
  return out;
}

/** Line by line. */
export const diffLines = (before: string, after: string): Piece[] => lcsDiff(before.split("\n"), after.split("\n"));

/** Word by word, keeping the spaces, for a line or a short text that changed. */
export function diffWords(before: string, after: string): Piece[] {
  const words = (t: string) => t.split(/(\s+)/).filter((w) => w !== "");
  const merged: Piece[] = [];
  for (const p of lcsDiff(words(before), words(after))) {
    const last = merged.at(-1);
    if (last && last.type === p.type) last.text += p.text;
    else merged.push({ ...p });
  }
  return merged;
}

/** Lines changed, as hunks with `context` unchanged lines around them; the rest is folded. */
export type Hunk = { pieces: Piece[]; skippedBefore: number };

export function hunks(pieces: Piece[], context = 2): { hunks: Hunk[]; skippedAfter: number } {
  const keep = pieces.map(() => false);
  pieces.forEach((p, i) => {
    if (p.type === "same") return;
    for (let k = Math.max(0, i - context); k <= Math.min(pieces.length - 1, i + context); k++) keep[k] = true;
  });
  const out: Hunk[] = [];
  let skipped = 0;
  let current: Hunk | null = null;
  pieces.forEach((p, i) => {
    if (!keep[i]) {
      skipped++;
      current = null;
      return;
    }
    if (!current) {
      current = { pieces: [], skippedBefore: skipped };
      out.push(current);
      skipped = 0;
    }
    current.pieces.push(p);
  });
  return { hunks: out, skippedAfter: skipped };
}
