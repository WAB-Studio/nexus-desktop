// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { keep, loadKept } from "./kept";

test("who writes without a pause has it kept every second, and the last of it when the window closes", async () => {
  vi.useFakeTimers();
  const written: unknown[] = [];
  await loadKept({ read: async () => ({}), write: async (_, value) => void written.push(value) });
  for (let key = 1; key <= 12; key++) {
    keep("draft", key);
    vi.advanceTimersByTime(200);
  }
  expect(written).toEqual([5, 10]);
  window.dispatchEvent(new Event("pagehide"));
  expect(written).toEqual([5, 10, 12]);
  vi.useRealTimers();
});
