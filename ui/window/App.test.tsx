// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import type { ModuleInfo } from "../api/modules";
import i18n from "../i18n";
import { App } from "./App";
import { nativeEntries } from "./entries";

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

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

test("studyAid's view says when it can't start (RF-34)", async () => {
  mockIPC((cmd) => {
    if (cmd === "list_modules") return [{ id: "studyaid", enabled: true, view: { kind: "local" } }];
    if (cmd === "show_web_view") throw { code: "not_installed", detail: "no shortcut script" };
    if (cmd === "session_status") return { signedIn: true, email: "a@b.co" };
    if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space" };
    if (cmd === "history") return [];
  });
  render(<App />);
  const sidebar = await screen.findByRole("navigation", { name: i18n.t("window.sidebar") });
  fireEvent.click(await within(sidebar).findByRole("button", { name: i18n.t("studyaid.name") }));
  expect(await screen.findByText(i18n.t("studyaid.errors.not_installed"))).toBeTruthy();
});

test("turning a module off and on keeps the native entries, and picking it shows its website (RF-07, RF-08)", async () => {
  const shown: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "list_modules") return [nodex(true)];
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
    if (cmd === "session_status") return { signedIn: false, email: null };
    if (cmd === "list_modules") return [nodex(true)];
  });
  render(<App />);
  expect(await screen.findByRole("textbox")).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: i18n.t("window.sidebar") })).toBeNull();
});

test("the sidebar toggles full and rail with its button and Ctrl+B, and keeps the choice (RF-07)", async () => {
  mockIPC(
    (cmd) => {
      if (cmd === "list_modules") return [nodex(true)];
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
