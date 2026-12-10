// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import i18n from "../i18n";
import { Recorder } from "./Recorder";

afterEach(cleanup);

const SETTINGS = { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic" } };

test("before recording, the meters measure the chosen sources and their levels reach the card (RF-28)", async () => {
  const meters: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "meeting_meter") meters.push(args);
      if (cmd === "meeting_sources") return [];
      if (cmd === "meeting_microphones") return [{ id: "headset", name: "Headset", default: true }];
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "default" } };
      if (cmd === "meetings_settings") return SETTINGS;
    },
    { shouldMockEvents: true },
  );
  render(<Recorder now={[]} />);

  // Live before Start: the card opens the meters itself. A meter opened before the microphones arrive is restarted
  // (and its readings cleared) once they do, so the level is sent only after the meter on the chosen headset.
  const chosen = { others: { kind: "all" }, mic: { id: null, name: "Headset" } };
  await waitFor(() => expect(meters).toContainEqual(chosen));
  await emit("meeting-level", { meeting: null, channel: "mic", rms: -20, peak: -12.5 });

  const meter = await screen.findByRole("meter", { name: i18n.t("meetings.recorder.meterMe") });
  // Sent until it lands: under a loaded run the card may still be subscribing when the first level comes.
  await waitFor(async () => {
    await emit("meeting-level", { meeting: null, channel: "mic", rms: -20, peak: -12.5 });
    expect(meter.getAttribute("aria-valuenow")).toBe("-12.5");
  });
  expect(screen.getByText(i18n.t("meetings.recorder.peak", { value: "-12.5" }))).toBeTruthy();
  // A level of a recording doesn't move the idle meters.
  await emit("meeting-level", { meeting: "another", channel: "mic", rms: -3, peak: -1 });
  expect(meter.getAttribute("aria-valuenow")).toBe("-12.5");
});

test("a double click on Start sends one start (RF-27)", async () => {
  const starts: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "start_meeting") {
        starts.push(args);
        return new Promise(() => {}); // the core hasn't answered yet
      }
      if (cmd === "meeting_sources" || cmd === "meeting_microphones") return [];
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "none" } };
      if (cmd === "meetings_settings") return SETTINGS;
    },
    { shouldMockEvents: true },
  );
  render(<Recorder now={[]} />);

  const start = await screen.findByRole("button", { name: i18n.t("meetings.recorder.start") });
  fireEvent.click(start);
  fireEvent.click(start);
  await waitFor(() => expect(starts).toHaveLength(1));
  expect((start as HTMLButtonElement).disabled).toBe(true);
});
