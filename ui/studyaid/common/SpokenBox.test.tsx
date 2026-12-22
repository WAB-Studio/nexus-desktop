// @vitest-environment jsdom
// What is heard of a spoken answer is graded: it goes after what was written, with its recording.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import type { Heard } from "studyaid-client/recordings";
import { afterEach, beforeAll, expect, test } from "vitest";
import type { Recorder } from "../cards/ShadowPanel";
import i18n from "../i18n";
import { RecorderContext, SpokenBox } from "./SpokenBox";

beforeAll(() => i18n.changeLanguage("en"));
afterEach(cleanup);

const heard: Heard = {
  model: "small",
  text: " I missed it.",
  duration: 1,
  words: [" I", " missed", " it."].map((word) => ({ word, start: 0, end: 1, probability: word === " missed" ? 0.6 : 0.9 })),
};
const kept: string[] = [];

function Answer() {
  const [text, setText] = useState("Well,");
  return <SpokenBox aria-label="answer" value={text} onChange={setText} language="en-GB" onRecorded={(recording) => kept.push(recording)} />;
}

test("said after what was written, with the words to check underlined until they are changed", async () => {
  const recorder: Recorder = { start: async () => {}, stop: async () => ({ recording: "r1", heard, url: "" }), cancel() {} };
  render(
    <I18nextProvider i18n={i18n}>
      <RecorderContext value={recorder}>
        <Answer />
      </RecorderContext>
    </I18nextProvider>,
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start voice input" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop voice input" })));
  const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "answer" });
  expect(box.value).toBe("Well, I missed it.");
  expect(kept).toEqual(["r1"]);
  const underlined = () => [...document.querySelectorAll("u")].map(({ textContent }) => textContent);
  expect(underlined()).toEqual(["missed"]);
  fireEvent.change(box, { target: { value: "Well, I miss it." } });
  expect(underlined()).toEqual([]);
});
