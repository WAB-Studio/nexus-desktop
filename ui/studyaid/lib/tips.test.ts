import { describe, expect, it } from "vitest";
import { openTip, TIP_EVERY, TIP_TIMES, type TipState } from "./tips";

const open = (ids: string[], from: TipState = { opened: [], shown: 0, off: false }) => {
  let state = from;
  const shown: string[] = [];
  for (const id of ids) {
    const r = openTip(state, id);
    if (r.show) shown.push(id);
    state = r.next;
  }
  return { shown, state };
};
const ids = (n: number) => Array.from({ length: n }, (_, i) => `e${i + 1}`);

describe("a kind's tip", () => {
  it(`shows on the first exercise, then every ${TIP_EVERY}, at most ${TIP_TIMES} times`, () => {
    expect(open(ids(30)).shown).toEqual(["e1", "e6", "e11"]);
  });

  it("counts an exercise opened again once, and never shows after «Don't show again»", () => {
    expect(open(["e1", "e1", "e2", "e3", "e2", "e4", "e5", "e6"]).shown).toEqual(["e1", "e6"]);
    expect(open(ids(12), { opened: [], shown: 0, off: true }).shown).toEqual([]);
  });
});
