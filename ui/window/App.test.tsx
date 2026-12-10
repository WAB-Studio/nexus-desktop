// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import type { ModuleInfo } from "../api/modules";
import i18n from "../i18n";
import { App } from "./App";
import { nativeEntries } from "./entries";

afterEach(cleanup);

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

test("the sidebar shows the enabled modules, then the native views, and follows modules-changed", async () => {
  mockIPC(
    (cmd) => {
      if (cmd === "list_modules") return [meetings(false), nodex(true)];
      if (cmd === "history" || cmd === "queue") return [];
    },
    { shouldMockEvents: true },
  );
  render(<App />);
  const sidebar = screen.getByRole("navigation", { name: i18n.t("window.sidebar") });
  // Each name without its icon letter.
  const natives = () => nativeEntries.map(({ label }) => i18n.t(label));
  const entries = () => within(sidebar).getAllByRole("button").map((button) => button.textContent?.slice(1));

  await waitFor(() =>
    expect(entries()).toEqual([i18n.t("nodex.name"), ...natives()]),
  );

  await act(() => emit("modules-changed", [meetings(true), nodex(false)]));
  expect(entries()).toEqual([i18n.t("meetings.name"), ...natives()]);
});

test("studyAid's view says when it can't start (RF-34)", async () => {
  mockIPC((cmd) => {
    if (cmd === "list_modules") return [{ id: "studyaid", enabled: true, view: { kind: "local" } }];
    if (cmd === "show_web_view") throw { code: "not_installed", detail: "no shortcut script" };
    if (cmd === "history" || cmd === "queue") return [];
  });
  render(<App />);
  expect(await screen.findByText(i18n.t("studyaid.errors.not_installed"))).toBeTruthy();
});
