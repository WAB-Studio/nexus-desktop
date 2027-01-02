// @vitest-environment jsdom
// RF-35: Qwen is for whoever wants it; a PC where it would be slow is told so before the 2.4 GB.
import { mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test } from "vitest";
import i18n from "../i18n";
import QwenVoice from "./QwenVoice";

beforeAll(() => i18n.changeLanguage("en"));
afterEach(cleanup);

test("a slow PC or one without memory is warned, and can download it all the same", async () => {
  for (const [more, warning] of [
    [{}, null],
    [{ slow: 7 }, /^Not recommended on this PC.* about 7 seconds/],
    [{ lacksGb: 6 }, /the 6 GB of free memory now/],
    [{ lacksGb: 6, never: true }, /^Not recommended: this PC/],
  ] as const) {
    const view = { gpu: null, slow: null, full: false, lacksGb: null, never: false, sizeMb: 2_430, installed: false, chosen: true, failure: null, downloading: null, ...more };
    mockIPC((command) => (command === "studyaid_qwen" ? view : undefined), { shouldMockEvents: true });
    const { container } = render(<QwenVoice />);
    await screen.findByRole("button", { name: /Download/ });
    const said = container.querySelector(".voice-model-warning")?.textContent ?? null;
    if (warning) expect(said).toMatch(warning);
    else expect(said).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Qwen's speed" })).not.toBeNull();
    cleanup();
  }
  mockIPC(() => ({ gpu: null, installed: true, chosen: false }), { shouldMockEvents: true });
  render(<QwenVoice />);
  await screen.findByRole("status");
  expect(screen.queryByRole("radiogroup", { name: "Qwen's speed" })).toBeNull();
});
