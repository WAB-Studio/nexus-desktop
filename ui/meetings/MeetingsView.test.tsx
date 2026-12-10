// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeAll, expect, test } from "vitest";
import type { CurrentMeeting } from "../api/meetings";
import i18n from "../i18n";
import { MeetingsView } from "./MeetingsView";

// jsdom lays nothing out: give the view a size so the virtual list renders its rows.
beforeAll(() => {
  for (const size of ["clientHeight", "clientWidth"])
    Object.defineProperty(HTMLElement.prototype, size, { configurable: true, value: 800 });
});

test("the list shows a meeting being processed, and opening it shows it waits for a Deepgram key (RF-30)", async () => {
  const waiting: CurrentMeeting = {
    id: "7d6c8a52-1f3e-4b7a-9a51-0c2d4e5f6a7b",
    app: "zoom",
    title: "Weekly sync",
    stage: { kind: "processing", step: "deepgram_key", started_at_ms: Date.now() - 60_000, ended_at_ms: Date.now(), duration_ms: 60_000, short: false },
  };
  mockIPC(
    (cmd) => {
      if (cmd === "meetings_now") return [waiting];
      if (cmd === "meeting_captions" || cmd === "meetings_history" || cmd === "meeting_transcript") return [];
      if (cmd === "meetings_settings")
        return { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic", suggestLabels: true, words: true } };
    },
    { shouldMockEvents: true },
  );
  render(<MeetingsView />);

  // One line for every meeting waiting for the key, never a notification each (RF-30).
  expect(await screen.findByText(i18n.t("meetings.keyWaiting.count", { count: 1 }))).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /Zoom/ }));
  // The detail's code loads lazily: slow while the other test files run beside this one.
  const state = await screen.findByRole("status", {}, { timeout: 5000 });
  expect(state.textContent).toContain(i18n.t("meetings.step.deepgram_key"));
  expect(screen.getByRole("button", { name: i18n.t("meetings.detail.openConnections") })).toBeTruthy();
});
