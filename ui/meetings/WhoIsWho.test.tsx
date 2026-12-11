// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { PastMeeting } from "../api/meetings";
import i18n from "../i18n";
import type { Line } from "./entries";
import { useAudio } from "./Player";
import { WhoIsWho } from "./WhoIsWho";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const meeting = { id: "m1", title: "Weekly", context: "Zoom", started_at_ms: 0, voices: {} } as unknown as PastMeeting;
const lines: Line[] = [
  { ordinal: 0, at: "0:00", ms: 0, endMs: 4_000, speaker: "ch0:speaker_0", text: "Good morning", doubtful: false },
];

/** The meeting's page: Who is who over the audio the detail keeps. */
function Page() {
  const audio = useAudio(meeting.id);
  const [open, setOpen] = useState(true);
  return open ? <WhoIsWho meeting={meeting} lines={lines} audio={audio} onDone={() => setOpen(false)} /> : null;
}

test("leaving Who is who stops the sample playing and lets the audio go", async () => {
  mockIPC(() => []);
  mockConvertFileSrc("windows");
  const element = { pause: vi.fn(), removeAttribute: vi.fn(), play: () => Promise.resolve(), paused: false };
  vi.stubGlobal(
    "Audio",
    class {
      constructor() {
        return element;
      }
    },
  );
  render(<Page />);

  // The voices show once the people to choose from are read.
  fireEvent.click(await screen.findByRole("button", { name: i18n.t("meetings.who.play") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("meetings.who.cancel") }));

  await waitFor(() => expect(element.pause).toHaveBeenCalled());
  expect(element.removeAttribute).toHaveBeenCalledWith("src");
});
