// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { Activity } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { ExerciseDetail, TestsView } from "studyaid-client/api";
import { keys } from "../../data/client";
import { queryClient } from "../../data/query";
import i18n from "../../i18n";
import { ExerciseContext, type ExerciseScreen } from "../contracts";
import TestsPanel from "./TestsPanel";

beforeAll(() => i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
});

const NO_TESTS: TestsView = { last: null, failing: [], never: [], passing: [] };

/** Nexus's core: a run says what the test says, and each command is noted. */
function fakeCore(refusal?: string) {
  const commands: string[] = [];
  let stream: Channel<unknown> | undefined;
  mockIPC((command, args) => {
    if (command === "studyaid_stream") {
      if (refusal) throw { code: "refused", detail: { status: 409, message: refusal } };
      stream = (args as { onEvent: Channel<unknown> }).onEvent;
      commands.push("run");
    }
    if (command !== "studyaid_request") return;
    const { method, path } = (args as { request: { method: string; path: string } }).request;
    if (method === "DELETE") commands.push(`stop ${path}`);
    return NO_TESTS;
  });
  const send = (message: object) => (stream as unknown as { onmessage: (message: object) => void }).onmessage(message);
  return {
    commands,
    say: (event: string, data: object) => act(async () => send({ kind: "event", event, data })),
    end: () => act(async () => send({ kind: "end" })),
  };
}

const flushed = vi.fn(async () => {});
const page = (shown = true) => (
  <I18nextProvider i18n={i18n}>
    <QueryClientProvider client={queryClient}>
      <ExerciseContext value={{ detail: { exercise: { id: "pairs" } } as ExerciseDetail, flush: flushed as () => Promise<void> } as ExerciseScreen}>
        <Activity mode={shown ? "visible" : "hidden"}>
          <TestsPanel />
        </Activity>
      </ExerciseContext>
    </QueryClientProvider>
  </I18nextProvider>
);
const press = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })));
const output = () => screen.getByRole("region", { name: "Output" }).textContent;

test("a run goes on with its screen hidden or gone, waits its place, and ends once the server has stopped it", async () => {
  const core = fakeCore();
  const { rerender, unmount } = render(page());
  await press("Run tests");
  expect(core.commands).toEqual(["run"]);
  await core.say("queued", { position: 2 });
  expect(screen.getByRole("status").textContent).not.toBe("");
  await core.say("queued", { position: 0 });
  expect(screen.getByRole("status").textContent).toBe("");
  rerender(page(false));
  await core.say("output", { text: "one\n" });
  unmount();
  await core.say("output", { text: "two\n" });
  render(page());
  await vi.waitFor(() => expect(output()).toBe("one\ntwo\n"));

  await press("Stop");
  expect(core.commands).toEqual(["run", "stop /api/exercises/pairs/tests"]);
  screen.getByRole("button", { name: "Running…" });
  await core.say("stopped", {});
  await core.end();
  screen.getByRole("button", { name: "Run tests" });
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  expect(output()).toBe("one\ntwo\n");
});

test("nothing runs over work that is not saved, and a run the server left halfway says so", async () => {
  const core = fakeCore();
  render(page());
  flushed.mockRejectedValueOnce(new Error("The file is too large"));
  await press("Run tests");
  expect(screen.getByRole("status").textContent).toBe("The file is too large");
  expect(core.commands).toEqual([]);
  await press("Run tests");
  await core.end();
  expect(screen.getByRole("status").textContent).toBe("studyAid failed");
});

test("a run whose window closed is still the server's, and can be stopped from the next one", async () => {
  const core = fakeCore("The tests are already running");
  render(page());
  await press("Run tests");
  expect(screen.getByRole("status").textContent).toBe("The tests are already running");
  await press("Stop");
  expect(core.commands).toEqual(["stop /api/exercises/pairs/tests"]);
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  expect(screen.getByRole("status").textContent).not.toContain("already");
});

test("a command that prints without end draws the screen a few times a second, and only its end is kept", async () => {
  const core = fakeCore();
  render(page());
  await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Terminal" })));
  vi.useFakeTimers();
  const box = screen.getByRole("textbox", { name: "Command" });
  fireEvent.change(box, { target: { value: "yes" } });
  await act(async () => fireEvent.submit(box));
  const log = screen.getByRole("region", { name: "Terminal" }).querySelector("pre")!;
  let drawn = 0;
  const watched = new MutationObserver(() => drawn++);
  watched.observe(log, { characterData: true, childList: true, subtree: true });
  for (let i = 0; i < 500; i++) await core.say("output", { text: `${i} ${"y".repeat(98)}\n` });
  expect(drawn).toBe(0);
  await act(async () => vi.advanceTimersByTime(100));
  expect(drawn).toBe(1);
  expect(log.textContent).toHaveLength(20_000);
  expect(log.textContent).toMatch(/499 y+\n$/);
  // What it may have written is read again.
  const read = vi.spyOn(queryClient, "invalidateQueries");
  await core.say("result", { exitCode: 2 });
  await core.end();
  expect(read).toHaveBeenCalledWith({ queryKey: keys.exercise("pairs") });
  await act(async () => vi.advanceTimersByTime(100));
  expect(log.textContent).toMatch(/\n\[exit 2\]\n$/);
});
