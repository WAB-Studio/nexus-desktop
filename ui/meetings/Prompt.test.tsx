// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeAll, expect, test } from "vitest";
import type { MeetingPrompt } from "../api/meetings";
import i18n from "../i18n";
import { Prompt } from "./Prompt";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
});

test("a Record that fails says why, so it never looks like it records (RF-27, RF-28)", async () => {
  const prompt: MeetingPrompt = { kind: "record", id: "p1", app: "zoom", title: "Weekly sync" };
  mockIPC(
    (cmd) => {
      if (cmd === "meeting_prompts") return [prompt];
      if (cmd === "answer_meeting_prompt") return Promise.reject({ code: "source", detail: "no device" });
      if (cmd === "meeting_recording_defaults") return { program: null, mic: { kind: "none" } };
      if (cmd === "meetings_settings") return { settings: { language: null } };
      if (cmd === "meetings_now" || cmd === "meeting_captions" || cmd === "meeting_microphones") return [];
    },
    { shouldMockEvents: true },
  );
  render(<Prompt />);

  fireEvent.click(await screen.findByRole("button", { name: i18n.t("meetings.answer.record") }));
  expect((await screen.findByRole("alert")).textContent).toBe(i18n.t("meetings.errors.source"));
});
