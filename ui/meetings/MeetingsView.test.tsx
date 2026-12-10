// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, test } from "vitest";
import type { CurrentMeeting } from "../api/meetings";
import i18n from "../i18n";
import { MeetingsView } from "./MeetingsView";

test("the view lists a recording meeting from the core's event, and Stop stops it (RF-28)", async () => {
  const calls: [string, unknown][] = [];
  mockIPC(
    (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === "meetings_now" || cmd === "meeting_captions" || cmd === "meetings_history") return [];
    },
    { shouldMockEvents: true },
  );
  render(<MeetingsView />);
  expect(await screen.findByText(i18n.t("meetings.view.nowEmpty"))).toBeTruthy();

  const zoom: CurrentMeeting = {
    id: "7d6c8a52-1f3e-4b7a-9a51-0c2d4e5f6a7b",
    app: "zoom",
    title: "Weekly sync",
    stage: { kind: "recording", started_at_ms: Date.now() - 65_000 },
  };
  await act(() => emit("meetings-now-changed", [zoom]));
  expect(screen.getByText(`${i18n.t("meetings.apps.zoom")} · Weekly sync`)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: i18n.t("meetings.stop") }));
  expect(calls).toContainEqual(["stop_meeting", { id: zoom.id }]);
});
