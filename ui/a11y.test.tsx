// @vitest-environment jsdom
// RNF-16: the main screens have no ARIA, name or role errors (axe). Contrast is tokens.test.ts's: jsdom lays nothing out.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import axe from "axe-core";
import type { ReactElement } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { Bar } from "./bar/Bar";
import i18n from "./i18n";
import { MeetingsView } from "./meetings/MeetingsView";
import { App } from "./window/App";

vi.mock("./api/bar", () => ({
  hideBar: vi.fn(),
  fitBarTo: () => () => {},
  onPhrase: () => Promise.resolve(() => {}),
  onBarBlur: () => Promise.resolve(() => {}),
  onBarShown: () => Promise.resolve(() => {}),
  openMainWindow: () => Promise.resolve(),
  barFocusLeftNexus: () => Promise.resolve(true),
  logBarKept: () => Promise.resolve(),
  reportBarState: () => {},
  showBarResult: () => Promise.resolve(),
}));

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  for (const size of ["clientHeight", "clientWidth"])
    Object.defineProperty(HTMLElement.prototype, size, { configurable: true, value: 800 });
});
afterEach(cleanup);

const fake = (signedIn: boolean, link: object = { state: "up" }) =>
  mockIPC(
    (cmd, args) => {
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Space" };
      if (cmd === "list_modules")
        return ["meetings", "studyaid"].map((id) => ({ id, enabled: true, view: { kind: "native" } }));
      if (cmd === "studyaid_link") return link;
      if (cmd === "studyaid_request" && (args as { request: { path: string } }).request.path === "/api/community/me") return null;
      if (cmd === "studyaid_flows" || cmd === "studyaid_request") return [];
      if (cmd === "meetings_settings")
        return { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic", suggestLabels: true } };
      if (cmd === "meeting_sources" || cmd === "meeting_microphones") return [];
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "default" } };
      if (cmd === "inbox_list" || cmd === "inbox_accounts" || cmd.startsWith("meeting")) return [];
    },
    { shouldMockEvents: true },
  );

async function violations(ui: ReactElement, ready: () => Promise<unknown>) {
  const { container } = render(ui);
  await ready();
  const { violations } = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

test("the sign-in, the Inbox, the bar and Meetings pass axe (RNF-16)", async () => {
  fake(false);
  expect(await violations(<App />, () => screen.findByRole("textbox"))).toEqual([]);
  cleanup();
  fake(true);
  expect(await violations(<App />, () => screen.findByRole("heading", { name: i18n.t("inbox.title") }))).toEqual([]);
  cleanup();
  expect(await violations(<Bar />, () => screen.findByRole("textbox", { name: i18n.t("bar.input") }))).toEqual([]);
  cleanup();
  expect(
    await violations(<MeetingsView />, () => screen.findByRole("button", { name: i18n.t("meetings.recorder.start") })),
  ).toEqual([]);
});

test("studyAid's frame, and what it shows without its server, pass axe (RNF-16)", async () => {
  const open = async () =>
    fireEvent.click(await screen.findByRole("button", { name: i18n.t("studyaid.name") }));
  fake(true);
  expect(
    await violations(<App />, async () => {
      await open();
      await screen.findByRole("navigation", { name: "studyAid" });
    }),
  ).toEqual([]);
  cleanup();
  fake(true, { state: "down", code: "unreachable" });
  expect(
    await violations(<App />, async () => {
      await open();
      await screen.findByRole("heading", { name: i18n.t("studyaid.view.link.unreachable.title") });
    }),
  ).toEqual([]);
});
