// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import type { ModuleInfo } from "../api/modules";
import i18n from "../i18n";
import { App } from "./App";
import { nativeEntries } from "./entries";

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});


const nodex = (enabled: boolean): ModuleInfo => ({
  id: "nodex",
  enabled,
  view: { kind: "web", url: "https://nodexshelf.vercel.app" },
});
const meetings = (enabled: boolean): ModuleInfo => ({ id: "meetings", enabled, view: { kind: "native" } });
// The sidebar's order: the native views, the apps, then Settings at the foot.
const order = (...apps: string[]) => [
  ...nativeEntries.filter(({ foot }) => !foot).map(({ label }) => i18n.t(label)),
  ...apps.map((id) => i18n.t(`${id}.name`)),
  ...nativeEntries.filter(({ foot }) => foot).map(({ label }) => i18n.t(label)),
];

test("the sidebar shows the native views, the enabled modules and Settings, and follows modules-changed", async () => {
  mockIPC(
    (cmd) => {
      if (cmd === "list_modules") return [meetings(false), nodex(true)];
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
      if (cmd === "history") return [];
    },
    { shouldMockEvents: true },
  );
  render(<App />);
  const sidebar = await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  const entries = () => [...sidebar.querySelectorAll("[data-item]")].map((button) => button.textContent);

  await waitFor(() => expect(entries()).toEqual(order("nodex")));

  await act(() => emit("modules-changed", [meetings(true), nodex(false)]));
  expect(entries()).toEqual(order("meetings"));
});

test("turning a module off and on keeps the native entries, and picking it shows its website (RF-07, RF-08)", async () => {
  const shown: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "list_modules") return [nodex(true)];
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
      if (cmd === "show_web_view") {
        shown.push((args as { module: string }).module);
        return null;
      }
      if (cmd.startsWith("inbox_")) return [];
    },
    { shouldMockEvents: true },
  );
  render(<App />);
  const sidebar = await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  const entries = () => [...sidebar.querySelectorAll("[data-item]")].map((button) => button.textContent);
  await waitFor(() => expect(entries()).toEqual(order("nodex")));

  // Off while it is on screen: another entry takes over, never an empty content.
  await act(() => emit("modules-changed", [nodex(false)]));
  expect(entries()).toEqual(order());
  shown.length = 0;
  await act(() => emit("modules-changed", [nodex(true)]));
  expect(entries()).toEqual(order("nodex"));

  await act(async () => within(sidebar).getByRole("button", { name: i18n.t("nodex.name") }).click());
  await waitFor(() => expect(shown).toContain("nodex"));
  expect(screen.getByRole("status").textContent).toContain(i18n.t("window.webLoading", { name: i18n.t("nodex.name") }));
});

test("a reload (F5) comes back to the view on screen, or to Home once its app is off (RF-07, RF-08)", async () => {
  let enabled = true;
  const shown: string[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "list_modules") return [nodex(enabled)];
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
      if (cmd === "show_web_view") {
        shown.push((args as { module: string }).module);
        return null;
      }
      if (cmd.startsWith("inbox_") || cmd === "history") return [];
    },
    { shouldMockEvents: true },
  );
  const onScreen = () => screen.getByRole("navigation", { name: i18n.t("window.sidebar") }).querySelector("[aria-current=page]")?.textContent;
  // Opened on a view from its address: that view, and the address no longer asks for it.
  window.history.replaceState(null, "", "/?view=settings");
  render(<App />);
  await waitFor(() => expect(onScreen()).toBe(i18n.t("window.settings")));
  expect(window.location.search).toBe("");
  const sidebar = screen.getByRole("navigation", { name: i18n.t("window.sidebar") });
  await waitFor(() => within(sidebar).getByRole("button", { name: i18n.t("nodex.name") }));
  await act(async () => within(sidebar).getByRole("button", { name: i18n.t("nodex.name") }).click());
  await waitFor(() => expect(shown).toContain("nodex"));

  // The page goes and comes back, as F5 does: the same website is shown again.
  cleanup();
  shown.length = 0;
  render(<App />);
  await waitFor(() => expect(onScreen()).toBe(i18n.t("nodex.name")));
  await waitFor(() => expect(shown).toEqual(["nodex"]));

  cleanup();
  enabled = false;
  render(<App />);
  await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  await waitFor(() => expect(onScreen()).toBe(i18n.t(nativeEntries[0].label)));
});

test("signed out, the window is only the sign-in (RNF-05)", async () => {
  mockIPC((cmd) => {
    if (cmd === "consent") return { accepted: true, version: 1 };
    if (cmd === "session_status") return { signedIn: false, email: null };
    if (cmd === "list_modules") return [nodex(true)];
  });
  render(<App />);
  expect(await screen.findByRole("textbox")).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: i18n.t("window.sidebar") })).toBeNull();
});

test("until the privacy policy is accepted the window is only the privacy screen; Accept sends its version (RF-64)", async () => {
  const accepted: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "consent") return { accepted: false, version: 3 };
    if (cmd === "accept_terms") accepted.push(args);
    if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
    if (cmd === "list_modules") return [nodex(true)];
    if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
    if (cmd === "history") return [];
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: i18n.t("consent.accept") }));
  expect(screen.queryByRole("navigation", { name: i18n.t("window.sidebar") })).toBeNull();

  await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  expect(accepted).toEqual([{ version: 3 }]);
});

test("which speech model to install is asked before the app when Nexus needs one, also once studyAid is on (RF-06)", async () => {
  const done: unknown[] = [];
  const small = { name: "small", sizeMb: 252, downloaded: false };
  const pc = { whisperAsks: true, whisperModels: [small, { name: "medium", sizeMb: 785, downloaded: false }] };
  mockIPC((cmd, args) => {
    if (cmd === "consent") return { accepted: true, version: 1 };
    if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
    if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space", ...pc };
    if (cmd.includes("whisper_model")) done.push([cmd, args]);
    if (cmd === "list_modules" || cmd === "history") return [];
  }, { shouldMockEvents: true });
  render(<App />);
  expect(await screen.findByRole<HTMLInputElement>("radio", { name: /small/, checked: true })).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: i18n.t("window.sidebar") })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: /medium/ }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("window.voiceModel.install") }));
  // The app opens at once: the download goes on behind it.
  await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  expect(done).toEqual([
    ["set_whisper_model", { model: "medium" }],
    ["download_whisper_model", { model: "medium" }],
  ]);

  // Nothing needs one, until studyAid is turned on.
  cleanup();
  pc.whisperAsks = false;
  render(<App />);
  await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  pc.whisperAsks = true;
  await act(() => emit("modules-changed", []));
  await screen.findByRole("radio", { name: /small/, checked: true });
});

test("the sidebar toggles full and rail with its button and Ctrl+B, and keeps the choice (RF-07)", async () => {
  mockIPC(
    (cmd) => {
      if (cmd === "list_modules") return [nodex(true)];
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
      if (cmd.startsWith("inbox_")) return [];
    },
    { shouldMockEvents: true },
  );
  const { container } = render(<App />);
  await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  const mode = () => container.querySelector(".window")?.getAttribute("data-sidebar");
  expect(mode()).toBe("full");

  await act(async () => screen.getByRole("button", { name: i18n.t("window.sidebarToggle.full") }).click());
  expect(mode()).toBe("rail");
  // The rail's arrow opens it again.
  await act(async () => screen.getByRole("button", { name: i18n.t("window.sidebarToggle.rail") }).click());
  expect(mode()).toBe("full");
  fireEvent.keyDown(window, { key: "b", ctrlKey: true });
  expect(mode()).toBe("rail");
  // A field that used it (bold) keeps it.
  const taken = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, cancelable: true });
  taken.preventDefault();
  fireEvent(window, taken);
  expect(mode()).toBe("rail");
  // From inside a website, the core sends the shortcut as an event.
  await act(() => emit("toggle-sidebar"));
  expect(mode()).toBe("full");
  await act(() => emit("toggle-sidebar"));
  expect(mode()).toBe("rail");

  cleanup();
  const again = render(<App />);
  await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  expect(again.container.querySelector(".window")?.getAttribute("data-sidebar")).toBe("rail");
});

test("the apps move by dragging and with Alt+Up/Down, and the move is announced (RF-07)", async () => {
  const sent: string[][] = [];
  const app = (id: string): ModuleInfo => ({ id, enabled: true, view: { kind: "native" } });
  mockIPC(
    (cmd, args) => {
      if (cmd === "list_modules") return [app("homefund"), app("meetings"), app("nodex")];
      if (cmd === "set_module_order") sent.push((args as { order: string[] }).order);
      if (cmd === "consent") return { accepted: true, version: 1 };
      if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
      if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
      if (cmd === "history") return [];
    },
    { shouldMockEvents: true },
  );
  render(<App />);
  const sidebar = await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  const nodexButton = await within(sidebar).findByRole("button", { name: i18n.t("nodex.name") });
  const apps = [...sidebar.querySelectorAll<HTMLElement>("[data-reorder]")];
  // Each app 40 px tall, from the top.
  apps.forEach((button, index) => {
    button.getBoundingClientRect = () => ({ top: index * 40, height: 40 }) as DOMRect;
  });

  // Drag Nodex above HomeFund: the line shows where it lands, and the click that ends the drag doesn't open it.
  const list = apps[0].closest("ul")!;
  fireEvent.pointerDown(nodexButton, { button: 0, clientY: 100 });
  fireEvent.pointerMove(list, { clientY: 10 });
  expect(apps[0].closest("li")!.dataset.drop).toBe("before");
  fireEvent.pointerUp(list);
  fireEvent.click(nodexButton);
  expect(sent).toEqual([["nodex", "homefund", "meetings"]]);
  expect(nodexButton.getAttribute("aria-current")).toBeNull();

  // The core answers with the new order; Alt+Down then moves the focused app one down.
  await act(() => emit("modules-changed", [app("nodex"), app("homefund"), app("meetings")]));
  const homefund = within(sidebar).getByRole("button", { name: i18n.t("homefund.name") });
  homefund.focus();
  fireEvent.keyDown(homefund, { key: "ArrowDown", altKey: true });
  expect(sent[1]).toEqual(["nodex", "meetings", "homefund"]);
  await act(() => emit("modules-changed", [app("nodex"), app("meetings"), app("homefund")]));
  const moved = i18n.t("window.moved", { name: i18n.t("homefund.name"), position: 3, count: 3 });
  expect(screen.getByText(moved)).toBeTruthy();
  expect(document.activeElement?.getAttribute("data-id")).toBe("homefund");
});
