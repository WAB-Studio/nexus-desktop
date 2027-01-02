// @vitest-environment jsdom
import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, test, vi } from "vitest";
import { keep } from "./kept";

test("who writes without a pause has it kept every second, and the last of it when the window closes", () => {
  vi.useFakeTimers();
  const written: unknown[] = [];
  mockIPC((_, args) => void written.push((args as { value: unknown }).value));
  for (let key = 1; key <= 12; key++) {
    keep("draft", key);
    vi.advanceTimersByTime(200);
  }
  expect(written).toEqual([5, 10]);
  window.dispatchEvent(new Event("pagehide"));
  expect(written).toEqual([5, 10, 12]);
  vi.useRealTimers();
});
