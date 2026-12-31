// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { LogEntry } from "studyaid-client/activity-log";
import { CATALOGS } from "studyaid-client/catalogs";
import { LOCALE_IDS, type Locale } from "studyaid-client/i18n";
import type { FlowInfo, FlowMessage } from "../api/studyaid";
import { Copy } from "../common/Copy";
import nexus from "../i18n";
import { App } from "../window/App";
import { api } from "./data/client";
import { useFlow } from "./data/flow";
import { LiveProvider } from "./data/live";
import { queryClient } from "./data/query";
import i18n from "./i18n";

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

interface Asked {
  method: string;
  path: string;
  body: unknown;
}

/** Nexus's window with studyAid on; `answer` is its server. */
function fakeNexus(answer: (request: Asked) => unknown = () => null, core: (cmd: string, args: unknown) => unknown = () => undefined) {
  mockIPC(
    (cmd, args) => {
      const own = core(cmd, args);
      if (own !== undefined) return own;
      if (cmd === "list_modules") return [{ id: "studyaid", enabled: true, view: { kind: "native" } }];
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_request") {
        const { request } = args as { request: Asked };
        return request.path === "/api/community/me" ? null : answer(request);
      }
      if (cmd === "studyaid_flows" || cmd === "history" || cmd.startsWith("inbox_")) return [];
    },
    { shouldMockEvents: true },
  );
  render(<App />);
}

const sidebarEntry = async (name: string) =>
  within(await screen.findByRole("navigation", { name: nexus.t("window.sidebar") })).findByRole("button", { name });
const openStudyAid = async () => fireEvent.click(await sidebarEntry("studyAid"));

test("each of the five languages is the module's alone: Nexus and its sidebar stay in theirs", async () => {
  let language: Locale = "en";
  fakeNexus(({ path }) => (path === "/api/status" ? { language } : []));
  await openStudyAid();
  const nav = await screen.findByRole("navigation", { name: "studyAid" });
  const roadmap = (lng: Locale) => (CATALOGS[lng].settings as { nav: { roadmap: string } }).nav.roadmap;
  for (language of LOCALE_IDS) {
    await act(() => emit("studyaid-news", { event: "language_changed", data: { id: 1, type: "language_changed" } }));
    await within(nav).findByRole("link", { name: roadmap(language) });
    expect(nav.closest("[lang]")?.getAttribute("lang")).toBe(language);
    expect(await sidebarEntry(nexus.t("window.history"))).toBeTruthy();
  }
  // A shared control speaks the language of where it is.
  const { container } = render(
    <>
      <Copy text="" />
      <I18nextProvider i18n={i18n}>
        <Copy text="" />
      </I18nextProvider>
    </>,
  );
  expect(container.textContent).toBe(`${nexus.t("common.copy")}Копировать`);
});

test("the activity log has what happens in studyAid, the length of what is pasted, and nothing of the rest of Nexus", async () => {
  await i18n.changeLanguage("en");
  localStorage.setItem("studyaid.language", "en");
  const logged: LogEntry[] = [];
  fakeNexus(({ path, body }) => {
    if (path === "/api/log") logged.push(...(body as { entries: LogEntry[] }).entries);
    return path === "/api/status" ? { language: "en" } : [];
  });
  await openStudyAid();
  const nav = await screen.findByRole("navigation", { name: "studyAid" });
  fireEvent.click(within(nav).getByRole("link", { name: "Roadmap" }));
  fireEvent.paste(nav, { clipboardData: { getData: () => "my whole answer" } });

  // Another entry: studyAid stays mounted, hidden, and stops listening.
  logged.length = 0;
  const inbox = await sidebarEntry(nexus.t("inbox.title"));
  fireEvent.click(inbox);
  await waitFor(() => expect(logged.at(-1)?.type).toBe("hidden"));
  expect(logged).toContainEqual(expect.objectContaining({ type: "page", page: "/roadmap" }));
  expect(logged).toContainEqual(expect.objectContaining({ type: "paste", chars: 15 }));
  expect(JSON.stringify(logged)).not.toContain("my whole answer");
  expect(JSON.stringify(logged)).not.toContain(nexus.t("inbox.title"));

  logged.length = 0;
  fireEvent.keyDown(inbox, { key: "a" });
  fireEvent.click(await screen.findByRole("heading", { name: nexus.t("inbox.title") }));
  await openStudyAid();
  // Where it was, with only the time away logged.
  expect(within(nav).getByRole("link", { name: "Roadmap" }).getAttribute("aria-current")).toBe("page");
  fireEvent.click(await sidebarEntry(nexus.t("inbox.title")));
  await waitFor(() => expect(logged.map(({ type }) => type)).toEqual(["visible", "hidden"]));
});

test("studyAid zooms as a website does, and the rest of Nexus stays at 100 % (RF-63)", async () => {
  let percent = 110;
  const window: number[] = [];
  fakeNexus(({ path }) => (path === "/api/status" ? { language: "en" } : []), (cmd, args) => {
    if (cmd === "web_zoom") return percent;
    if (cmd === "step_web_zoom") percent += (args as { closer: boolean }).closer ? 10 : -10;
    if (cmd === "step_web_zoom") return emit("web-zoom", { module: "studyaid", percent });
    if (cmd === "zoom_window") return window.push((args as { percent: number }).percent);
  });
  const inbox = await sidebarEntry(nexus.t("inbox.title"));
  await openStudyAid();
  const nav = await screen.findByRole("navigation", { name: "studyAid" });
  await waitFor(() => expect(window.at(-1)).toBe(110));
  fireEvent.keyDown(nav, { key: "+", ctrlKey: true });
  await waitFor(() => expect(window.at(-1)).toBe(120));
  // Half a notch, twice; without Ctrl it scrolls.
  fireEvent.wheel(nav, { deltaY: 200 });
  fireEvent.wheel(nav, { deltaY: 50, ctrlKey: true });
  fireEvent.wheel(nav, { deltaY: 50, ctrlKey: true });
  await waitFor(() => expect(window.at(-1)).toBe(110));
  fireEvent.click(inbox);
  await waitFor(() => expect(window.at(-1)).toBe(100));
  fireEvent.keyDown(inbox, { key: "+", ctrlKey: true });
  expect(percent).toBe(110);
});

test("a refusal is read in the server's words and logged without them", async () => {
  const journey: string[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "log_ui_events")
      journey.push(...(args as { events: { message: string }[] }).events.map(({ message }) => message));
    if (cmd === "studyaid_request") throw { code: "refused", detail: { status: 404, message: "No such exercise: loops" } };
  });
  const refused = await api.exercise("python-loops").catch((error) => error);
  expect(refused).toMatchObject({ code: "refused", status: 404, message: "No such exercise: loops" });
  expect(journey.join("\n")).toMatch(/GET \/api\/exercises\/: failed \d+ ms: refused/);
  expect(journey.join("\n")).not.toContain("loops");
});

test("a turn started before the window closed is found again with all it said, and its text stays until the transcript has it", async () => {
  const turn: FlowInfo<"tutor-turn"> = {
    id: "0b7c9a52-7e0c-4a57-9f8e-3f6f6a0f1c11",
    flow: "tutor-turn",
    args: { exerciseId: "loops", text: "why?" },
    background: false,
    startedMs: 0,
  };
  type Message = FlowMessage<"tutor-turn">;
  const watchers: Channel<Message>[] = [];
  const said: Message[] = [{ kind: "event", atMs: 0, event: "delta", data: { text: "Because " } }];
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_flows") return [turn];
      if (cmd === "studyaid_link") return { state: "down" };
      if (cmd === "studyaid_watch_flow") {
        const { onEvent } = args as { onEvent: Channel<Message> };
        watchers.push(onEvent);
        said.forEach((message) => onEvent.onmessage(message));
      }
    },
    { shouldMockEvents: true },
  );
  let transcript = () => {};
  function Tutor() {
    const { live } = useFlow(["tutor-turn"], {
      mine: ({ exerciseId }) => exerciseId === "loops",
      initial: "",
      reduce: (text, event) => (event.event === "delta" ? text + event.data.text : text),
      onEnd: () => new Promise<void>((resolve) => (transcript = resolve)),
    });
    return <p>{live ?? "no turn"}</p>;
  }
  const open = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <Tutor />
        </LiveProvider>
      </QueryClientProvider>,
    );
  open();
  await screen.findByText("Because");
  cleanup();

  said.push({ kind: "event", atMs: 0, event: "delta", data: { text: "it loops" } });
  open();
  await screen.findByText("Because it loops");
  await act(async () => watchers.at(-1)!.onmessage({ kind: "done", value: null }));
  await act(() => emit("studyaid-flows-changed", []));
  expect(screen.getByText("Because it loops")).toBeTruthy();
  await act(async () => transcript());
  await screen.findByText("no turn");
});
