import { expect, test } from "vitest";
import { isKnown, parseWork, plays } from "./workFile";

test("what a newer server writes in work.json is saved back as it came, a new way to answer too", () => {
  const saved = {
    later: { kept: true },
    parts: [
      { id: "a", ask: "Listen.", input: "text", listen: true, typing: "keys", steps: [], final: "x", weight: 2 },
      { id: "b", ask: "Turn it.", input: "hologram", spin: 3, steps: [], final: "" },
    ],
  };
  const work = parseWork(saved);
  expect(work).toEqual(saved);
  expect(work.parts.map(({ input }) => isKnown(input))).toEqual([true, false]);
  expect(work.parts.map(plays)).toEqual([true, false]);
});

test("a file half written still opens", () => {
  const empty = { ask: "", input: "math", steps: [], final: "" };
  expect(parseWork({ parts: [null, { id: "x", final: 3 }] }).parts).toEqual([
    { ...empty, id: "1" },
    { ...empty, id: "x" },
  ]);
  expect(parseWork(null)).toEqual({ parts: [] });
});
