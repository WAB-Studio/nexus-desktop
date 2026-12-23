// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { HabitsView } from "studyaid-client/habits";
import { expect, test } from "vitest";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import HabitsPage from "./HabitsPage";

test("what is cleared in a habit's form is taken off it", async () => {
  await i18n.changeLanguage("en");
  const week = { start: "2026-12-21", done: 1, target: 5, minutesDone: 10, minutesPlanned: 50 };
  const definition = { name: "Read", cadence: { kind: "per_week", n: 5 }, minutes: 10, cue: "After dinner", study: true } as const;
  const view: HabitsView = {
    today: "2026-12-21",
    earliest: "2026-12-14",
    habits: [{ id: "h", definition, since: "2026-12-01", today: true, checkedToday: false, week, weeks: [], strip: [] }],
  };
  let changed: unknown;
  mockIPC((cmd, args) => {
    if (cmd !== "studyaid_request") return;
    const { method, path, body } = (args as { request: { method: string; path: string; body: unknown } }).request;
    if (method === "PATCH") changed = body;
    return path.startsWith("/api/habits") ? view : { tracks: [], courses: [] };
  });
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <HabitsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Change" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "" } });
  fireEvent.change(screen.getByRole("textbox", { name: "When (optional)" }), { target: { value: " " } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(changed).toEqual({ name: "Read", cadence: { kind: "per_week", n: 5 }, minutes: null, cue: null, track: null, study: true }),
  );
  // The form gives way to the habit, as it is now.
  await screen.findByRole("button", { name: "Change" });
});
