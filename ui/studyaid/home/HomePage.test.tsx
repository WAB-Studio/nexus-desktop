// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { expect, test, vi } from "vitest";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import HomePage from "./HomePage";

const exercise = (id: string, status: string) => ({
  id,
  title: id,
  status,
  track: "ux",
  topics: [],
  depth: 1,
  language: null,
  kind: "problems",
  kindIcon: "problem",
  kindLabel: "Problems",
  onHold: null,
});

/** Work the server does not take: of an exercise that is gone, or that says why itself. */
const refused = (exerciseId: string, status: number) => ({
  exerciseId,
  path: `${exerciseId}.py`,
  state: "refused",
  error: { code: "refused", detail: { status, message: "" } },
});

test("what the home shows outlives a failed refresh, a page that fails is said in its place, and «Practice more» says why it can't", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await i18n.changeLanguage("en");
  queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
  let failing = (_path: string) => false;
  const asked = vi.fn();
  const answers: Record<string, unknown> = {
    "/api/curriculum": { tracks: [{ id: "ux", name: "Design" }, { id: "en", name: "English" }], courses: [] },
    "/api/weekly": { weekStart: "2026-12-21", weekEnd: "2026-12-27", met: false, tracks: [{ track: "en", name: "English", done: 2, target: 2 }] },
    "/api/focus": [],
    "/api/generation": { running: [], queued: [], recent: [], max: 8 },
    "/api/curriculum/agent": { transcript: [], proposal: null, profileProposal: null, habitProposal: null, busy: false },
    "/api/cards/due": { cards: [], due: 0, minutes: 0 },
    "/api/habits": { habits: [] },
    "/api/notifications/recent": [],
    "/api/exercises?page=0": { open: [exercise("open one", "pending")], closed: [exercise("closed one", "closed")], closedTotal: 11, pageSize: 10 },
  };
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_flows") return [];
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_unsaved_files") return [refused("gone", 404), refused("open one", 400)];
      if (cmd !== "studyaid_request") return;
      const { method, path } = (args as { request: { method: string; path: string } }).request;
      asked(path);
      if (method === "POST" || failing(path)) throw { code: "refused", detail: { status: 503, message: `no ${path}` } };
      return answers[path];
    },
    { shouldMockEvents: true },
  );
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <MemoryRouter>
            <HomePage />
          </MemoryRouter>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  await screen.findByText("closed one");
  await screen.findByText(/“gone.py” never reached studyAid/);
  expect(screen.queryByText(/open one.py/)).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Practice more" }));
  expect((await screen.findByRole("alert")).textContent).toBe("no /api/generate");

  failing = (path) => path === "/api/exercises?page=1";
  fireEvent.click(screen.getByRole("button", { name: "Older" }));
  await screen.findByText("no /api/exercises?page=1");
  expect(screen.getByText("open one")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Newer" }));
  await screen.findByText("closed one");

  // The server restarts: everything is asked again, and none of it answers.
  failing = () => true;
  asked.mockClear();
  await act(() => emit("studyaid-link", { state: "down", code: "restarting" }));
  await act(() => emit("studyaid-link", { state: "up" }));
  await waitFor(() => expect(asked).toHaveBeenCalledWith("/api/weekly"));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  for (const text of ["open one", "closed one", "English"]) expect(screen.getByText(text)).toBeTruthy();
});
