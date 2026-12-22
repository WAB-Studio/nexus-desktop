// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { CurriculumAgentEntry } from "studyaid-client/api";
import type { FlowInfo } from "../../api/studyaid";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { DesignerPanel } from "./DesignerPanel";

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

const BUSY = "The curriculum agent is still answering the previous message";

/** The designer over a fake core. `flows` are the ones that run; `refuse` turns new ones down. */
function open(props: { welcome?: boolean } = {}) {
  const core = { transcript: [] as CurriculumAgentEntry[], flows: [] as FlowInfo[], refuse: false, channel: null as Channel<unknown> | null };
  mockIPC(
    (cmd, args) => {
      const { request, onEvent, flow, args: given } = args as Record<string, any>;
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_flows") return core.flows;
      if (cmd === "studyaid_request")
        return request.path === "/api/curriculum/agent"
          ? { transcript: core.transcript, proposal: null, profileProposal: null, habitProposal: null, busy: false, activity: [], interrupted: false, autoApply: false, weaknessReview: false }
          : request.path === "/api/curriculum"
            ? { tracks: [], courses: [] }
            : [];
      if (cmd === "studyaid_watch_flow") core.channel = onEvent;
      if (cmd === "studyaid_run_flow") {
        if (core.refuse) throw { code: "refused", detail: { status: 409, message: BUSY } };
        core.channel = onEvent;
        return { id: "turn", flow, args: given, background: false, startedMs: Date.now() };
      }
    },
    { shouldMockEvents: true },
  );
  core.refuse = props.welcome ?? false;
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <MemoryRouter>
            <DesignerPanel {...props} />
          </MemoryRouter>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return core;
}
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const send = async (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => fireEvent.keyDown(box(), { key: "Enter" }));
};

test("a message stays in the box until the server has it, and one it refuses is still there", async () => {
  const core = open();
  await screen.findByText(/in your own words/);
  core.refuse = true;
  await send("Pause Ruby");
  await screen.findByText(BUSY);
  expect(box().value).toBe("Pause Ruby");

  core.refuse = false;
  await send("Pause Ruby");
  await waitFor(() => expect(box().value).toBe(""));
  expect(screen.queryByText(BUSY)).toBeNull();
  // Its words go on being shown until the transcript has them.
  core.transcript = [
    { ts: "2027-01-01T10:00:00Z", role: "student", text: "Pause Ruby" },
    { ts: "2027-01-01T10:01:00Z", role: "agent", text: "Ruby waits." },
  ];
  await act(async () => core.channel!.onmessage({ kind: "done", value: null }));
  await screen.findByText("Ruby waits.");
  expect(screen.getAllByText("Pause Ruby")).toHaveLength(1);
});

test("the welcome the server refused is left written, to be sent again", async () => {
  open({ welcome: true });
  await screen.findByText(BUSY);
  await waitFor(() => expect(box().value).toBe("Hi, let's get started."));
});

test("a turn the designer takes on its own shows here and can be stopped; other pending work is not its turn", async () => {
  const core = open();
  await screen.findByText(/in your own words/);
  const work = (id: string, kind: string) =>
    ({ id, flow: "agent-work", args: { id, kind, waited: false }, background: true, startedMs: Date.now() }) as FlowInfo;
  await act(() => emit("studyaid-flows-changed", [work("a", "manual")]));
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  await act(() => emit("studyaid-flows-changed", [work("a", "manual"), work("b", "designer")]));
  await screen.findByRole("button", { name: "Stop" });
  await act(async () => core.channel!.onmessage({ kind: "event", atMs: Date.now(), event: "delta", data: { text: "The next course is" } }));
  await screen.findByText("The next course is");
});
