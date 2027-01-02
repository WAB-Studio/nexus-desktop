// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Listen } from "./Listen";

test("a sound that takes a while shows that it is coming, and one that is ready does not; only the last one pressed waits", async () => {
  vi.useFakeTimers();
  render(["ready", "slow", "other"].map((name) => <Listen key={name} className="" label={name} play={() => (name === "ready" ? Promise.resolve() : new Promise(() => {}))} />));
  const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
  const waiting = () => screen.getAllByRole("button").flatMap((button) => (button.getAttribute("aria-busy") ? [button.getAttribute("aria-label")] : []));
  const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await press("ready");
  await after(1000);
  expect(waiting()).toEqual([]);
  await press("slow");
  await after(100);
  expect(waiting()).toEqual([]);
  await after(100);
  expect(waiting()).toEqual(["slow"]);
  await press("other");
  await after(1000);
  expect(waiting()).toEqual(["other"]);
  vi.useRealTimers();
});
