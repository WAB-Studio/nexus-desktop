// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, test } from "vitest";
import i18n from "../i18n";
import { Recorder } from "./Recorder";

test("before recording, the meters measure the chosen sources and their levels reach the card (RF-28)", async () => {
  const calls: string[] = [];
  mockIPC(
    (cmd) => {
      calls.push(cmd);
      if (cmd === "meeting_sources") return [];
      if (cmd === "meeting_microphones") return [{ id: "headset", name: "Headset", default: true }];
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "default" } };
      if (cmd === "meetings_settings")
        return { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic" } };
    },
    { shouldMockEvents: true },
  );
  render(<Recorder now={[]} />);

  // Live before Start: the card opens the meters itself.
  await waitFor(() => expect(calls).toContain("meeting_meter"));
  await emit("meeting-level", { meeting: null, channel: "mic", rms: -20, peak: -12.5 });

  const meter = await screen.findByRole("meter", { name: i18n.t("meetings.recorder.meterMe") });
  await waitFor(() => expect(meter.getAttribute("aria-valuenow")).toBe("-12.5"));
  expect(screen.getByText(i18n.t("meetings.recorder.peak", { value: "-12.5" }))).toBeTruthy();
  // A level of a recording doesn't move the idle meters.
  await emit("meeting-level", { meeting: "another", channel: "mic", rms: -3, peak: -1 });
  expect(meter.getAttribute("aria-valuenow")).toBe("-12.5");
});
