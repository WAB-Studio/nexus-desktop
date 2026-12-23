import { describe, expect, it } from "vitest";
import { diffLines, diffWords, hunks } from "./diff";

describe("diff", () => {
  it("marks the lines removed and added and keeps the rest", () => {
    expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { type: "same", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "B" },
      { type: "same", text: "c" },
      { type: "add", text: "d" },
    ]);
  });

  it("diffs a changed line word by word", () => {
    expect(diffWords("I am at B1. I work on it outside", "I am at B1. I work on it in the app")).toEqual([
      { type: "same", text: "I am at B1. I work on it " },
      { type: "del", text: "outside" },
      { type: "add", text: "in the app" },
    ]);
  });

  it("folds unchanged lines far from a change", () => {
    const before = Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n");
    const after = before.replace("l10", "L10");
    const { hunks: h, skippedAfter } = hunks(diffLines(before, after), 2);
    expect(h).toHaveLength(1);
    expect(h[0]!.skippedBefore).toBe(8);
    expect(h[0]!.pieces.map((p) => p.text)).toEqual(["l8", "l9", "l10", "L10", "l11", "l12"]);
    expect(skippedAfter).toBe(7);
  });
});
