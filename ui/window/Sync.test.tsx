// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import type { SyncStatus } from "../api/sync";
import { SKELETON_DELAY_MS } from "../common/Skeleton";
import i18n from "../i18n";
import { Sync } from "./Sync";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("a page still loading shows its skeleton only after a short delay, so a quick load doesn't flash", () => {
  vi.useFakeTimers();
  mockIPC(() => new Promise(() => {}));
  render(<Sync />);
  const skeleton = () => screen.queryByRole("status", { name: i18n.t("common.loading") });

  expect(skeleton()).toBeNull();
  act(() => vi.advanceTimersByTime(SKELETON_DELAY_MS));
  expect(skeleton()).not.toBeNull();
});


const timelog: SyncStatus = {
  job: "timelog",
  state: "ok",
  pending: 0,
  lastAttemptMs: 1,
  nextRetryMs: null,
  error: null,
  lastItems: 0,
};

test("Run now shows Running until the try ends, then what it did (RF-39)", async () => {
  let finish: (status: SyncStatus) => void = () => {};
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "sync_jobs") return [timelog];
    if (cmd === "retry_sync") return new Promise<SyncStatus>((resolve) => (finish = resolve));
  });
  render(<Sync />);
  const name = i18n.t("window.sync.jobs.timelog");

  fireEvent.click(await screen.findByRole("button", { name: i18n.t("window.sync.runNowLabel", { job: name }) }));
  const busy = screen.getByRole("button", { name: i18n.t("window.sync.runningLabel", { job: name }) });
  expect(busy).toHaveProperty("disabled", true);
  expect(screen.getByText(i18n.t("window.sync.state.running"))).toBeTruthy();
  fireEvent.click(busy);
  expect(calls.filter((cmd) => cmd === "retry_sync")).toHaveLength(1);

  await act(async () => finish({ ...timelog, lastAttemptMs: 2 }));

  const button = await screen.findByRole("button", { name: i18n.t("window.sync.runNowLabel", { job: name }) });
  expect(button).toHaveProperty("disabled", false);
  expect(screen.getByRole("status").textContent).toBe(i18n.t("window.sync.outcome.nothingNew"));
});
