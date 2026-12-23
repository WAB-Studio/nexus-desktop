// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { MemoryRouter } from "react-router";
import { Toaster } from "sonner";
import type { AppNotification } from "studyaid-client/api";
import { expect, test, vi } from "vitest";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { Shown } from "../Layout";
import { playSound } from "../lib/sounds";
import { NewsAlerts } from "./NewsAlerts";

vi.mock("../lib/sounds", () => ({ playSound: vi.fn() }));

test("news is heard at once, seen when studyAid shows, and never said twice", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await i18n.changeLanguage("en");
  const ready: AppNotification = { id: 7, type: "exercise_generated", ts: "2026-12-21T10:00:00Z", exerciseId: "loops", title: "Loops" };
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_flows") return [];
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_request") return (args as { request: { path: string } }).request.path.endsWith("recent") ? [ready] : null;
    },
    { shouldMockEvents: true },
  );
  const view = (shown: boolean) => (
    <QueryClientProvider client={queryClient}>
      <LiveProvider>
        <MemoryRouter>
          <Toaster />
          <Shown value={shown}>
            <NewsAlerts />
          </Shown>
        </MemoryRouter>
      </LiveProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(view(false));
  await act(() => emit("studyaid-news", { event: ready.type, data: ready }));
  expect(playSound).toHaveBeenCalledExactlyOnceWith("ready");
  expect(screen.queryByText("Exercise ready: Loops")).toBeNull();

  rerender(view(true));
  await screen.findByText("Exercise ready: Loops");
  // The link comes back, and the server's recent news with it.
  await act(() => emit("studyaid-link", { state: "down", code: "restarting" }));
  await act(() => emit("studyaid-link", { state: "up" }));
  rerender(view(false));
  rerender(view(true));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getAllByText("Exercise ready: Loops")).toHaveLength(1);
  expect(playSound).toHaveBeenCalledTimes(1);
});
