import { expect, test } from "vitest";
import { parseDiff } from "../../lib/patch";
import { diffText } from "./diffText";

test("a comment goes on the line of the new file it was started on, across hunks", () => {
  const [file] = parseDiff("diff --git a/a.rb b/a.rb\n--- a/a.rb\n+++ b/a.rb\n@@ -1,2 +1,2 @@\n-old\n+new\n same\n@@ -40 +40,2 @@ def x\n forty\n+forty-one\n");
  const diff = diffText(file);
  const rows = diff.file.text.split("\n");
  expect(rows).toEqual(["@@ -1,2 +1,2 @@", "old", "new", "same", "@@ -40 +40,2 @@ def x", "forty", "forty-one"]);
  expect(rows.map((_, index) => diff.newAt(index + 1))).toEqual([null, null, 1, 2, null, 40, 41]);
  expect(diff.codeAt(diff.rowOf(41))).toBe("forty-one");
  expect(diff.rowOf(12)).toBe(0);
});
