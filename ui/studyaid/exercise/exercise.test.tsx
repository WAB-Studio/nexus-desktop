// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import { Activity } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { ExerciseDetail } from "studyaid-client/api";
import type { PartStatus } from "studyaid-client/exercise";
import type { FlowInfo, FlowMessage } from "../../api/studyaid";
import { standInForLayers } from "../../common/browserLayers";
import { api, keys } from "../data/client";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import { ExerciseList } from "../home/ExerciseList";
import i18n from "../i18n";
import ExercisePage from "./ExercisePage";

beforeAll(async () => {
  standInForLayers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

const README = "# Loops\n\n## Context\n\nTwelve operators.\n\n## The problem\n\nWrite the goals.\n";
const WORK = `{"parts":[{"id":"a","ask":"One.","input":"text","steps":[],"final":"x"},{"id":"b","ask":"Two.","input":"text","steps":[],"final":""}]}`;
const DETAIL: ExerciseDetail = {
  exercise: {
    id: "loops",
    title: "Loops",
    summary: "",
    track: "algorithms",
    kind: "problems",
    kindLabel: "Problems",
    kindIcon: "problem",
    topics: [{ id: "loops", role: "main" }],
    depth: 1,
    scaffolding: "high",
    language: null,
    case: "",
    created_at: "2026-12-01T10:00:00Z",
    status: "in_progress",
  },
  view: ["start-here", "work", "solution"],
  screen: { work: "work.json", canvasPieces: null, calculator: [], conversation: false, tips: [] },
  submission: { state: "none", parts: [] },
  targetLanguage: null,
  writtenInTarget: null,
  speech: null,
  math: false,
  events: [],
  reports: [],
  chatOpen: true,
  activeSeconds: 0,
  learn: { order: "problem", phase: "solve", explanation: "shown", attempted: false, lesson: null },
};
const feedback = (...statuses: PartStatus[]): Partial<ExerciseDetail> => ({
  submission: { state: "feedback", parts: statuses.map((status, index) => ({ part: "ab"[index], status })) },
});

/** Nexus's core with one exercise; `change` is what its server says of it from then on. */
function fakeNexus(first: Partial<ExerciseDetail> = {}, work = WORK) {
  let detail = { ...DETAIL, ...first };
  let unsaved: object | null = null;
  let flows: FlowInfo[] = [];
  const watchers: Channel<FlowMessage<"submission">>[] = [];
  const commands: string[] = [];
  mockIPC(
    (command, args) => {
      if (command.startsWith("studyaid_")) commands.push(command);
      if (command === "studyaid_link") return { state: "up" };
      if (command === "studyaid_flows") return flows;
      if (command === "studyaid_unsaved_files") return [];
      if (command === "studyaid_open_file") {
        const content = { "README.md": README, "work.json": work }[(args as { file: { path: string } }).file.path] ?? null;
        return { content, version: content && "1" };
      }
      if (command === "studyaid_flush_work" && unsaved) throw unsaved;
      if (command === "studyaid_run_flow" || command === "studyaid_watch_flow") {
        const { onEvent, ...given } = args as { onEvent: Channel<FlowMessage<"submission">>; flow: "submission"; args: { exerciseId: string } };
        watchers.push(onEvent);
        if (command === "studyaid_watch_flow") return;
        const info = { id: "f1", flow: given.flow, args: given.args, background: false, startedMs: 0 };
        flows = [info];
        return info;
      }
      if (command !== "studyaid_request") return;
      const { path } = (args as { request: { path: string } }).request;
      if (path === "/api/exercises/loops") return detail;
      if (path === "/api/exercises/loops/files/work.json")
        return { path: "work.json", version: "1", content: work };
      if (path.startsWith("/api/curriculum")) return { tracks: [], courses: [], topics: {} };
      return [];
    },
    { shouldMockEvents: true },
  );
  return {
    commands,
    change: (next: Partial<ExerciseDetail>) => void (detail = { ...detail, ...next }),
    refuseSaves: (error: object | null) => void (unsaved = error),
    end: async (message: FlowMessage<"submission">) => {
      flows = [];
      await act(async () => watchers.at(-1)!.onmessage(message));
      await act(() => emit("studyaid-flows-changed", flows));
    },
  };
}

const page = (shown = true) => (
  <I18nextProvider i18n={i18n}>
    <QueryClientProvider client={queryClient}>
      <LiveProvider>
        <MemoryRouter initialEntries={["/exercises/loops"]}>
          <Activity mode={shown ? "visible" : "hidden"}>
            <Routes>
              <Route path="/" element={<ExerciseList />} />
              <Route path="/exercises/:id" element={<ExercisePage />} />
            </Routes>
          </Activity>
        </MemoryRouter>
      </LiveProvider>
    </QueryClientProvider>
  </I18nextProvider>
);
const button = (name: string) => screen.findByRole("button", { name });
const press = async (name: string) => fireEvent.click(await button(name));
/** Submit and its question, which names what is empty. */
async function submit() {
  await press("Submit");
  const question = await screen.findByRole("dialog");
  await within(question).findByText(/Part b is empty/);
  fireEvent.click(within(question).getByRole("button", { name: "Submit" }));
  await button("Grading…");
}

test("nothing of the problem shows before the lesson is done, a tab of a newer server asks to update, and the problem leads to the work", async () => {
  const nexus = fakeNexus({ learn: { ...DETAIL.learn, order: "learn", phase: "learn" } });
  render(page());
  await screen.findByRole("heading", { name: "Loops" });
  await button("I have a doubt");
  for (const gone of ["tab", "tabpanel"]) expect(screen.queryByRole(gone)).toBeNull();
  for (const gone of ["Submit", "More actions"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();

  nexus.change({ learn: DETAIL.learn, view: ["start-here", "hologram", "work"] as unknown as ExerciseDetail["view"] });
  await act(() => queryClient.invalidateQueries());
  await screen.findByText("Write the goals.");
  fireEvent.click(screen.getByRole("tab", { name: "hologram" }));
  await screen.findByRole("heading", { name: "Update Nexus" });

  nexus.change({ view: DETAIL.view });
  await act(() => queryClient.invalidateQueries());
  fireEvent.click(await screen.findByRole("tab", { name: "Start here" }));
  await press("Go to the exercise");
  expect(screen.getByRole("tab", { name: "Work" }).getAttribute("aria-selected")).toBe("true");
});

test.each(["after its lesson", "without a lesson", "a diagnostic"])("the exercise opens on Start here until something is answered, and then where they work: %s", async (kind) => {
  const lesson = kind === "after its lesson";
  const nexus = fakeNexus({ learn: { ...DETAIL.learn, ...(lesson && { order: "learn", phase: "learn" }) }, exercise: { ...DETAIL.exercise, diagnostic: kind === "a diagnostic" } });
  const opensOn = async (name: string) => {
    cleanup();
    queryClient.clear();
    render(page());
    expect((await screen.findByRole("tab", { name })).getAttribute("aria-selected")).toBe("true");
  };
  render(page());
  await screen.findByRole("heading", { name: "Loops" });
  // Time in it, or in its lesson, is no answer; nor is having looked at the work.
  nexus.change({ activeSeconds: 120, learn: DETAIL.learn });
  await opensOn("Start here");
  fireEvent.click(screen.getByRole("tab", { name: "Work" }));
  await opensOn("Start here");
  // Even when they left from Start here.
  nexus.change({ learn: { ...DETAIL.learn, attempted: true } });
  await opensOn("Work");
});

test("nothing is submitted over work that is not saved", async () => {
  const nexus = fakeNexus();
  nexus.refuseSaves({ code: "refused", detail: { status: 413, message: "The drawing is too large" } });
  render(page());
  await press("Submit");
  expect((await screen.findByRole("alert")).textContent).toContain("The drawing is too large");
  expect(screen.queryByRole("dialog")).toBeNull();
  nexus.refuseSaves(null);
  await submit();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a reported part says what the review found, once, and is no longer asked for", async () => {
  const nexus = fakeNexus();
  render(page());
  fireEvent.click(await screen.findByRole("tab", { name: "Work" }));
  const more = async () => (await screen.findAllByRole("region", { name: /^Part / })).map((part) => within(part).queryByRole("button", { name: "More actions" }));
  fireEvent.click((await more())[1]!);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Report this part" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Report" }));
  await screen.findByText("Reviewing…");
  const report = { part: "b", verdict: "compound" as const, void: ["b"] };
  nexus.change({ reports: [report] });
  await nexus.end({ kind: "done", value: report } as unknown as FlowMessage<"submission">);
  const label = await screen.findByText("Void");
  expect(label.title).toMatch(/^Void: it asked several things at once/);
  expect(label.closest("details")!.open).toBe(false);
  expect((await more()).map(Boolean)).toEqual([true, false]);
  expect(screen.getAllByRole("textbox", { name: /^Part ., your answer/ })).toHaveLength(1);
  await press("Submit");
  expect((await screen.findByRole("dialog")).textContent).not.toContain("is empty");
});

test("a part that nothing can play is left out once it failed, in a diagnostic too, and one said with nothing understood is not empty", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new DOMException("no sound", "NotSupportedError"));
  const parts = [{ id: "a", ask: "One.", input: "text", listen: true }, { id: "b", ask: "Two.", input: "speech", recordings: ["r1"], takes: 3, final: "" }];
  const nexus = fakeNexus({ exercise: { ...DETAIL.exercise, diagnostic: true }, submission: null, targetLanguage: "en-US", speech: { language: "en-US", models: [] } }, JSON.stringify({ parts }));
  mockConvertFileSrc("windows");
  render(page());
  fireEvent.click(await screen.findByRole("tab", { name: "Work" }));
  await button("Listen");
  expect(screen.queryByRole("button", { name: "I can't hear it" })).toBeNull();
  // Nothing is made until it is asked for.
  expect(document.querySelector("audio[src]")).toBeNull();
  await press("Listen");
  await press("I can't hear it");
  const report = { part: "a", verdict: "unheard" as const, void: ["a"] };
  nexus.change({ reports: [report] });
  await nexus.end({ kind: "done", value: report } as unknown as FlowMessage<"submission">);
  expect((await screen.findByText("Void")).title).toMatch(/could not be played or recorded/);
  await press("Finish diagnostic");
  expect((await screen.findByRole("dialog")).textContent).not.toContain("is empty");
});

test("a diagnostic skipped with some parts answered shows their answers, and the list never has it as open again", async () => {
  const exercise = { ...DETAIL.exercise, diagnostic: true };
  const nexus = fakeNexus({ exercise, submission: null });
  vi.spyOn(api, "diagnosticResults").mockResolvedValue([{ part: "a", kind: "open", answer: "x", criteria: [], grade: "ungraded" }]);
  const list = vi.spyOn(api, "exercises").mockResolvedValue({ open: [{ ...exercise, onHold: null }], closed: [], closedTotal: 0, pageSize: 10 } as unknown as Awaited<ReturnType<typeof api.exercises>>);
  await queryClient.prefetchQuery({ queryKey: keys.exerciseList(0), queryFn: () => api.exercises(0) });
  render(page());
  await press("Skip diagnostic");
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Skip diagnostic" }));
  await button("Closing…");
  // From here the server takes its time with the list.
  list.mockReturnValue(new Promise(() => {}));
  nexus.change({ exercise: { ...exercise, status: "closed" }, events: [{ type: "exercise_closed", data: { result: "abandoned", minutes: 1, selfAssessment: "right" } }] as unknown as ExerciseDetail["events"] });
  await nexus.end({ kind: "done", value: null } as unknown as FlowMessage<"submission">);
  fireEvent.click(await screen.findByRole("tab", { name: "Work" }));
  await screen.findByText(/^You skipped the diagnostic/);
  fireEvent.click(screen.getByRole("link", { name: "studyAid" }));
  await waitFor(() => expect(screen.queryByRole("tab")).toBeNull());
  expect(screen.queryByText(/^In progress/)).toBeNull();
});

test("the exercise is reported from beside Submit, saying what is wrong; void whole, it is closed and says why", async () => {
  const nexus = fakeNexus();
  render(page());
  fireEvent.click((await screen.findAllByRole("button", { name: "More actions" }))[0]!);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Report this exercise" }));
  const dialog = within(await screen.findByRole("dialog"));
  const send = dialog.getByRole<HTMLButtonElement>("button", { name: "Report" });
  expect(send.disabled).toBe(true);
  fireEvent.change(dialog.getByRole("textbox"), { target: { value: "Its figures contradict each other" } });
  fireEvent.click(send);
  await screen.findByText("Reviewing…");
  const report = { verdict: "upheld" as const };
  nexus.change({ reports: [report], exercise: { ...DETAIL.exercise, status: "closed", void: true }, submission: { state: "closed", parts: [] } });
  await nexus.end({ kind: "done", value: report } as unknown as FlowMessage<"submission">);
  await screen.findByText(/^Exercise void/);
  expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
});

test("with no connection the submission says that nothing was sent, until the server is back", async () => {
  const nexus = fakeNexus();
  nexus.refuseSaves({ code: "unreachable" });
  render(page());
  await press("Submit");
  expect((await screen.findByRole("alert")).textContent).toContain("Nothing was submitted.");
  await act(() => emit("studyaid-link", { state: "down", code: "unreachable" }));
  screen.getByRole("alert");
  await act(() => emit("studyaid-link", { state: "up", news: true }));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a submission found again after a reload: cut, it says so and can be sent again; with every part met, the close offers itself once", async () => {
  const nexus = fakeNexus();
  render(page());
  await submit();
  cleanup();
  queryClient.clear();
  render(page());
  await button("Grading…");
  await nexus.end({ kind: "failed", code: "refused", detail: { status: 410, message: "" } });
  await screen.findByRole("alert");
  await submit();
  expect(screen.queryByRole("alert")).toBeNull();

  nexus.change(feedback("met", "met"));
  await nexus.end({ kind: "done", value: null });
  fireEvent(await screen.findByRole("dialog", { name: "Close the exercise?" }), new Event("cancel", { cancelable: true }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(() => queryClient.invalidateQueries());
  await button("Close exercise");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("asking the tutor about what is selected leaves the cursor in its box, with the panel closed or open", async () => {
  fakeNexus();
  // jsdom lays nothing out.
  Range.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 50, 10);
  render(page());
  const problem = await screen.findByText("Write the goals.");
  for (const quotes of [1, 2]) {
    (document.activeElement as HTMLElement).blur();
    act(() => {
      window.getSelection()!.selectAllChildren(problem);
      document.dispatchEvent(new Event("selectionchange"));
    });
    // Its popover counts as hidden here.
    fireEvent.click(await screen.findByText("Ask tutor about this"));
    const box = await screen.findByPlaceholderText(/^Ask your doubt/);
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(document.querySelectorAll(".study-quote-remove")).toHaveLength(quotes);
    expect(document.querySelector(".selection-bar")).toBeNull();
  }
});

test("the exercise's time counts only while its screen shows", async () => {
  const { commands } = fakeNexus();
  const { rerender } = render(page());
  await screen.findByText("Write the goals.");
  const reports = () => commands.splice(0).filter((command) => /active|away/.test(command));
  expect(reports()).toContain("studyaid_active");
  rerender(page(false));
  expect(reports()).toEqual(["studyaid_away"]);
  fireEvent.keyDown(document.body, { key: "a" });
  expect(reports()).toEqual([]);
  rerender(page());
  expect(reports()).toEqual(["studyaid_active"]);
});
