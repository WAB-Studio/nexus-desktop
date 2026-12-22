// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { useMemo, useState } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { ExerciseDetail, TranscriptEntry } from "studyaid-client/api";
import { LiveProvider } from "../../data/live";
import { queryClient } from "../../data/query";
import i18n from "../../i18n";
import { ExerciseContext, TutorContext, type ExerciseScreen, type Tutor, type TutorMessage } from "../contracts";
import Panel from "./Panel";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
beforeEach(() => i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
  sessionStorage.clear();
});

const QUOTE = { text: "Each person pays what they ate.", source: "Start here · The problem" };
const said = (role: "student" | "tutor", text: string): TranscriptEntry => ({ ts: new Date().toISOString(), role, kind: "message", text });

/** The panel over a fake core. `refuse` turns a new turn down; `busy` is a turn that runs on another computer. */
async function open(core: { transcript?: TranscriptEntry[]; busy?: boolean; prepareTurn?: ExerciseScreen["prepareTurn"] } = {}) {
  const state = {
    transcript: core.transcript ?? [],
    busy: core.busy ?? false,
    refuse: null as (() => unknown) | null,
    started: [] as unknown[],
    channel: null as Channel<unknown> | null,
  };
  mockIPC(
    (cmd, args) => {
      const { request, onEvent, flow, args: given } = args as Record<string, any>;
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_flows") return [];
      if (cmd === "studyaid_request") {
        if (request.path.endsWith("/transcript")) return [...state.transcript];
        if (request.path.endsWith("/tutor"))
          return { busy: state.busy, entries: state.transcript.length, unanswered: !state.busy && state.transcript.at(-1)?.role === "student" };
        return [];
      }
      if (cmd !== "studyaid_run_flow") return;
      if (state.refuse) throw state.refuse();
      state.started.push([flow, given]);
      state.channel = onEvent;
      return { id: "turn", flow, args: given, background: false, startedMs: Date.now() };
    },
    { shouldMockEvents: true },
  );
  const exercise = {
    detail: { exercise: { id: "loops" }, chatOpen: true, submission: null } as unknown as ExerciseDetail,
    closed: false,
    prepareTurn: core.prepareTurn ?? (async () => ({})),
  } as ExerciseScreen;
  function Screen() {
    const [message, setMessage] = useState<TutorMessage>({ text: "", quotes: [QUOTE] });
    const tutor = useMemo(() => ({ open: true, message, setMessage, closing: false, box: () => {} }) as unknown as Tutor, [message]);
    return (
      <TutorContext value={tutor}>
        <Panel />
      </TutorContext>
    );
  }
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <MemoryRouter>
            <ExerciseContext value={exercise}>
              <Screen />
            </ExerciseContext>
          </MemoryRouter>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  await act(async () => {});
  return state;
}
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const send = async (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => fireEvent.keyDown(box(), { key: "Enter" }));
};
const chips = () => screen.queryAllByRole("button", { name: /Remove quote/ });

test("a message goes with the drawing and only over saved work, and stays in the box until the server has it", async () => {
  const canvas = { mediaType: "image/png" as const, base64: "AAAA" };
  let saved = false;
  const core = await open({
    prepareTurn: async () => {
      if (!saved) throw new Error("work.json is not saved");
      return { canvas };
    },
  });
  expect(core.started).toEqual([]);
  await send("Why?");
  await screen.findByText("work.json is not saved");
  saved = true;
  core.refuse = () => ({ code: "refused", detail: { status: 409, message: "The close is being written" } });
  await send("Why?");
  await screen.findByText("The close is being written");
  expect(core.started).toEqual([]);
  expect([box().value, chips().length]).toEqual(["Why?", 1]);

  core.refuse = null;
  await send("Why?");
  await waitFor(() => expect([box().value, chips().length]).toEqual(["", 0]));
  const text = `> **${QUOTE.source}**\n>\n> ${QUOTE.text}\n\nWhy?`;
  expect(core.started).toEqual([["tutor-turn", { exerciseId: "loops", text, canvas }]]);
});

test("one refused that is already in the chat leaves the box, and is asked again without writing it", async () => {
  const core = await open();
  fireEvent.click(chips()[0]);
  core.refuse = () => {
    core.transcript = [said("student", "Why?")];
    return { code: "refused", detail: { status: 503, message: "The usage limit is reached" } };
  };
  await send("Why?");
  const again = await screen.findByRole("button", { name: "Send it again" });
  screen.getByText("The usage limit is reached");
  expect(box().value).toBe("");
  core.refuse = null;
  await act(async () => fireEvent.click(again));
  expect(core.started).toEqual([["tutor-retry", { exerciseId: "loops" }]]);
});

test("what another computer asks and gets shows here, and nothing is sent meanwhile", async () => {
  const core = await open({ transcript: [said("student", "Why?")], busy: true });
  await screen.findByText(/still answering/);
  await send("And how?");
  expect(core.started).toEqual([]);
  core.transcript = [...core.transcript, said("tutor", "Because it waits.")];
  core.busy = false;
  await screen.findByText("Because it waits.", {}, { timeout: 4_000 });
  await waitFor(() => expect(screen.queryByText(/still answering/)).toBeNull());
  await send("And how?");
  expect(core.started).toHaveLength(1);
});
