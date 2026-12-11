// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

test("the meter's container keeps its height across level updates (RF-28)", async () => {
  mockIPC(
    (cmd) => {
      if (cmd === "meeting_sources") return [];
      if (cmd === "meeting_microphones") return [{ id: "headset", name: "Headset", default: true }];
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "default" } };
      if (cmd === "meetings_settings") return SETTINGS;
    },
    { shouldMockEvents: true },
  );
  render(<Recorder now={[]} />);
  const meter = await screen.findByRole("meter", { name: i18n.t("meetings.recorder.meterMe") });
  const box = meter.closest(".meter") as HTMLElement;
  // jsdom has no layout: what sets the height is the elements in the box, so none may appear or vanish with sound.
  const shape = () => [...box.querySelectorAll("*")].map((element) => element.className).join(" ");
  const silent = shape();
  for (const peak of [-45, -3, -100]) {
    await waitFor(async () => {
      await emit("meeting-level", { meeting: null, channel: "mic", rms: peak, peak });
      expect(meter.getAttribute("aria-valuenow")).toBe(String(peak));
    });
    expect(shape()).toBe(silent);
  }
});

test("after language, microphone and source changes in any order, levels keep reaching the meter (RF-28)", async () => {
  // The core as the card sees it: a meter runs from a start (which takes a while) until a stop.
  let running = false;
  const later = (ms: number) => new Promise((done) => setTimeout(done, ms));
  mockIPC(
    async (cmd) => {
      if (cmd === "meeting_meter") await later(10).then(() => (running = true));
      if (cmd === "stop_meeting_meter") running = false;
      if (cmd === "meeting_sources") return [{ process_id: 7, name: "discord", title: "Discord", window: "", playing: false }];
      if (cmd === "meeting_microphones")
        return [{ id: "headset", name: "Headset", default: true }, { id: "usb", name: "USB", default: false }];
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "default" } };
      if (cmd === "meetings_settings") return SETTINGS;
    },
    { shouldMockEvents: true },
  );
  render(<Recorder now={[]} />);
  const meter = await screen.findByRole("meter", { name: i18n.t("meetings.recorder.meterMe") });
  const pick = async (picker: string, option: string) => {
    const button = screen.getByRole("combobox", { name: i18n.t(picker) }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    fireEvent.click(screen.getAllByRole("option").find((o) => o.textContent?.startsWith(option))!);
  };
  const lands = (peak: number) =>
    waitFor(async () => {
      await act(async () => void (running && (await emit("meeting-level", { meeting: null, channel: "mic", rms: peak, peak }))));
      expect(meter.getAttribute("aria-valuenow")).toBe(String(peak));
    });

  const changes = [
    () => pick("meetings.recorder.language", i18n.t("meetings.recorder.languages.es")),
    () => pick("meetings.recorder.me", "USB"),
    () => pick("meetings.recorder.others", "Discord"),
    () => pick("meetings.recorder.language", i18n.t("meetings.recorder.languages.en")),
    () => pick("meetings.recorder.me", "Headset"),
    () => pick("meetings.recorder.others", i18n.t("meetings.recorder.allAudio")),
  ];
  let peak = -40;
  for (const change of [...changes, ...[...changes].reverse()]) {
    await change();
    await lands(++peak);
  }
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
