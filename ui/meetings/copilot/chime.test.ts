import { expect, test } from "vitest";
import { chimeTones } from "./chime";

test("each meeting slot chimes its own two tones (RF-44)", () => {
  const [first, second, third] = [0, 1, 2].map(chimeTones);
  expect(first[1]).toBeGreaterThan(first[0]); // meeting 1 rises
  expect(second[1]).toBeLessThan(second[0]); // meeting 2 falls
  expect(new Set([first, second, third].map((pair) => pair.join("-"))).size).toBe(3);
  expect(chimeTones(3)).toEqual(first);
});
