// The unsure words of a transcript are marked where they stand in the box, at a threshold above the grader's, and
// the marks follow the student's edits: one they touch goes, the others move with the text.

import { describe, expect, it } from "vitest";
import { CHECK_BELOW, shiftMarks, unsureMarks } from "./unsureWords";

const words = [
  { word: " Это", probability: 0.98 },
  { word: " моя", probability: 0.58 },
  { word: " книга.", probability: 0.95 },
  { word: " Она", probability: 0.4 },
];

describe("unsure words", () => {
  it("marks the words below the display threshold, which is above the grader's 0.5", () => {
    expect(CHECK_BELOW).toBeGreaterThan(0.5);
    const text = "Это моя книга. Она";
    // Appended after «Hi », at 3.
    const marks = unsureMarks(text, words, 3);
    expect(marks.map((m) => ("Hi " + text).slice(m.start, m.end))).toEqual(["моя", "Она"]);
  });

  it("leaves out a word not found in the text", () => {
    expect(unsureMarks("Это книга", [{ word: " моя", probability: 0.1 }], 0)).toEqual([]);
  });

  it("drops a mark the student edits, and moves the others with the text", () => {
    const before = "Это моя книга. Она";
    const marks = unsureMarks(before, words, 0);
    // «моя» → «мой»: that mark goes, «Она» stays where it is now.
    const after = "Это мой книга. Она";
    expect(shiftMarks(marks, before, after).map((m) => after.slice(m.start, m.end))).toEqual(["Она"]);
    // A word typed before both: they move.
    const longer = "Да, Это моя книга. Она";
    expect(shiftMarks(marks, before, longer).map((m) => longer.slice(m.start, m.end))).toEqual(["моя", "Она"]);
    // Emptied: none.
    expect(shiftMarks(marks, before, "")).toEqual([]);
  });
});
