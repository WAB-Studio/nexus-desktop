import { expect, test } from "vitest";
import type { Curriculum } from "studyaid-client/api";
import { trackColors } from "./trackColor";

const syllabus = (...ids: string[]) => ({ tracks: ids.map((id) => ({ id })), courses: [] }) as unknown as Curriculum;

test("the tracks in focus share no color while there are enough, and the first ones keep theirs whatever enters or leaves", () => {
  const nine = syllabus("a", "b", "c", "d", "e", "f", "g", "h", "i");
  const first = trackColors(syllabus("a", "b", "c", "d", "e", "f"), []);
  for (const inFocus of [[], ["g", "a"], ["a", "b", "d", "f", "g"], ["i", "h", "g", "c", "b", "a"]]) {
    const colors = trackColors(nine, inFocus);
    expect(new Set(inFocus.map((id) => colors.get(id))).size).toBe(inFocus.length);
    for (const [id, color] of first) expect(colors.get(id)).toBe(color);
  }
  // Alone, one past the palette has its place's too.
  expect(trackColors(nine, ["g"]).get("g")).toBe(first.get("a"));
});
