// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeAll, expect, test } from "vitest";
import type { CurrentMeeting, PastMeeting } from "../api/meetings";
import i18n from "../i18n";
import { Row } from "./MeetingList";
import { MeetingsView } from "./MeetingsView";
import { NameVoice, WithVoices } from "./Transcript";

// jsdom lays nothing out: give the view a size so the virtual list renders its rows.
beforeAll(() => {
  for (const size of ["clientHeight", "clientWidth"])
    Object.defineProperty(HTMLElement.prototype, size, { configurable: true, value: 800 });
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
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
      if (cmd === "meeting_captions" || cmd === "meetings_history" || cmd === "meeting_labels" || cmd === "meeting_transcript") return [];
      if (cmd === "meetings_settings")
        return { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic", suggestLabels: true } };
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

test("a reload (F5) opens the meeting that was open again; leaving the view forgets it (RF-30)", async () => {
  const meeting: CurrentMeeting = {
    id: "0b9c1a52-1f3e-4b7a-9a51-0c2d4e5f6a7b",
    app: "zoom",
    title: "Weekly sync",
    stage: { kind: "processing", step: "deepgram_key", started_at_ms: Date.now() - 60_000, ended_at_ms: Date.now(), duration_ms: 60_000, short: false },
  };
  mockIPC(
    (cmd) => {
      if (cmd === "meetings_now") return [meeting];
      if (cmd === "meeting_captions" || cmd === "meetings_history" || cmd === "meeting_labels" || cmd === "meeting_transcript") return [];
      if (cmd === "meetings_settings")
        return { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic", suggestLabels: true } };
    },
    { shouldMockEvents: true },
  );
  const first = render(<MeetingsView />);
  fireEvent.click(await screen.findByRole("button", { name: /Zoom/ }));
  await screen.findByRole("button", { name: i18n.t("meetings.detail.openConnections") }, { timeout: 5000 });
  expect(sessionStorage.getItem("meetings.opened")).toBe(meeting.id);

  // Leaving the view forgets it; F5 drops the page without unmounting it, so the new page finds it kept.
  first.unmount();
  expect(sessionStorage.getItem("meetings.opened")).toBeNull();
  sessionStorage.setItem("meetings.opened", meeting.id);
  render(<MeetingsView />);
  await screen.findByRole("button", { name: i18n.t("meetings.detail.openConnections") }, { timeout: 5000 });
}, 15_000);

const settings = { settings: { language: null, summaryModel: null, summaryEffort: "high", afterMeeting: "automatic", suggestLabels: true } };

test("a meeting with no try running says it waits its turn, and a failed one offers Retry in its row (RF-30)", async () => {
  const processing = (id: string, title: string, step: "queued" | "failed"): CurrentMeeting => ({
    id,
    app: "zoom",
    title,
    stage: { kind: "processing", step, started_at_ms: Date.now() - 60_000, ended_at_ms: Date.now(), duration_ms: 60_000, short: false },
  });
  const retried: unknown[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "meetings_now")
        return [processing("1d6c8a52-1f3e-4b7a-9a51-0c2d4e5f6a7b", "A", "queued"), processing("2d6c8a52-1f3e-4b7a-9a51-0c2d4e5f6a7b", "B", "failed")];
      if (cmd === "retry_meeting") retried.push(args);
      if (cmd === "meeting_captions" || cmd === "meetings_history" || cmd === "meeting_labels") return [];
      if (cmd === "meetings_settings") return settings;
    },
    { shouldMockEvents: true },
  );
  render(<MeetingsView />);

  expect(await screen.findByText(i18n.t("meetings.list.queued"))).toBeTruthy();
  expect(screen.queryByText(i18n.t("meetings.list.transcribing"))).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: i18n.t("meetings.detail.retry") }));
  expect(retried).toEqual([{ id: "2d6c8a52-1f3e-4b7a-9a51-0c2d4e5f6a7b" }]);
});

test("a voice key in the summary shows its name as text, or, unnamed, a «Voice n» link to name it (RF-32)", () => {
  const opened: string[] = [];
  render(
    <NameVoice.Provider value={(voice) => opened.push(voice)}>
      <p data-testid="said">
        <WithVoices text="ch1:speaker_0 asked ch0:speaker_0 and ch0:speaker_1." names={{ "ch0:speaker_0": "Ana" }} />
      </p>
    </NameVoice.Provider>,
  );

  const you = i18n.t("meetings.detail.me");
  const two = i18n.t("meetings.detail.speaker", { n: 2 });
  expect(screen.getByTestId("said").textContent).toBe(`${you} asked Ana and ${two}.`);
  // Only the unnamed voice is a link: "You" and Ana are plain text.
  const links = screen.getAllByRole("button");
  expect(links.map((link) => link.textContent)).toEqual([two]);
  fireEvent.click(links[0]);
  expect(opened).toEqual(["ch0:speaker_1"]);
});

test("a row shows its label as a breadcrumb and its tags apart, as #tags (RF-33)", () => {
  const meeting = {
    id: "5a1c8a52-1f3e-4b7a-9a51-0c2d4e5f6a7b",
    app: "zoom",
    title: "Corresur review",
    context: "zoom",
    started_at_ms: Date.now(),
    duration_ms: 60_000,
    archived: false,
    labels: ["techsed/corresur"],
    types: ["Demo"],
    summarised: null,
    transcribed: null,
  } as unknown as PastMeeting;
  render(<Row entry={{ kind: "past", id: meeting.id, meeting }} onOpen={() => {}} />);

  const label = screen.getByText("techsed › corresur");
  const tag = screen.getByText("#Demo");
  expect(label).not.toBe(tag);
  expect(label.textContent).not.toContain("#");
  expect(label.textContent).not.toContain("Demo");
});
