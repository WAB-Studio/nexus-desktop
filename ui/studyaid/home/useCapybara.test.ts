// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { usePlace } from "./useCapybara";

const NOTHING = { family: false, leaves: false, box: false, sun: false, raft: false, dive: false, dressed: false, headband: false, week: true };

test("the capybara is in one place, what happens once first, and ends what it waits for before it goes elsewhere", () => {
  const { result, rerender } = renderHook((has: object) => usePlace({ ...NOTHING, ...has }), { initialProps: {} });
  const at = () => `${result.current.place}${result.current.ending ? ", ending" : ""}`;
  expect(at()).toBe("week");
  rerender({ dive: true });
  expect(at()).toBe("dive");
  rerender({ dive: true, sun: true });
  expect(at()).toBe("sun");
  rerender({ dive: true, sun: true, family: true });
  expect(at()).toBe("family");
  rerender({ sun: true });
  expect(at()).toBe("sun");
  // Claude is back: it gets up first, whatever comes meanwhile; and lies down again if the limit does.
  rerender({ dive: true });
  expect(at()).toBe("sun, ending");
  rerender({ sun: true });
  expect(at()).toBe("sun");
  rerender({});
  act(() => result.current.onEnd());
  expect(at()).toBe("week");
});
