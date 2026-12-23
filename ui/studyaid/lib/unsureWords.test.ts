// The unsure words of a transcript are marked where they stand in the box, by the model that heard them, and
// the marks follow the student's edits: one they touch goes, the others move with the text.

import { describe, expect, it } from "vitest";
import { shiftMarks, unsureMarks } from "./unsureWords";

const words = [
  { word: " Это", probability: 0.98 },
  { word: " моя", probability: 0.58 },
  { word: " книга.", probability: 0.95 },
  { word: " Она", probability: 0.75 },
];
const heard = { model: "small", words } as const;

describe("unsure words", () => {
  it("marks the words the model that heard them was not sure of, each in its own measure", () => {
    const text = "Это моя книга. Она";
    // Appended after «Hi », at 3.
    const marked = (model: "small" | "large-v3-turbo") =>
      unsureMarks(text, { model, words }, 3).map((m) => ("Hi " + text).slice(m.start, m.end));
    expect(marked("small")).toEqual(["моя", "Она"]);
    expect(marked("large-v3-turbo")).toEqual(["моя"]);
  });

  it("leaves out a word not found in the text", () => {
    expect(unsureMarks("Это книга", { model: "small", words: [{ word: " моя", probability: 0.1 }] }, 0)).toEqual([]);
  });

  it("drops a mark the student edits, and moves the others with the text", () => {
    const before = "Это моя книга. Она";
    const marks = unsureMarks(before, heard, 0);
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
