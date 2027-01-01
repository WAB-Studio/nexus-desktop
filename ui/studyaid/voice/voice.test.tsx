// @vitest-environment jsdom
// What the student says is graded or sent: it reaches its box, after what was written, whatever happens meanwhile.
import { mockIPC } from "@tauri-apps/api/mocks";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import type { Curriculum } from "studyaid-client/api";
import type { Heard } from "studyaid-client/recordings";
import { afterEach, beforeAll, expect, test } from "vitest";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { DictatedBox } from "./Dictated";
import { SpokenBox } from "./SpokenBox";
import { isEnough, spokenOf, Take, type Said } from "./Take";
import { voicesFor } from "./voices";

beforeAll(() => i18n.changeLanguage("en"));
afterEach(cleanup);

const word = (word: string, probability = 0.9) => ({ word, probability });
const heard: Heard = { model: "small", text: " I missed it.", pauses: 0, seconds: 1, words: [word(" I"), word(" missed", 0.6), word(" it.")] };

function Boxes({ kept }: { kept: string[] }) {
  const [answer, setAnswer] = useState("Well,");
  const [note, setNote] = useState("");
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <SpokenBox aria-label="answer" value={answer} onChange={setAnswer} language="en-GB" onRecorded={(recording) => kept.push(recording)} />
        <DictatedBox aria-label="note" value={note} onChange={setNote} />
      </QueryClientProvider>
    </I18nextProvider>
  );
}

/** Two boxes over a core whose recordings `keep` gives to the server. */
async function open(keep: () => object) {
  const asked: string[] = [];
  mockIPC(
    (command) => {
      if (command.startsWith("studyaid_")) asked.push(command.slice("studyaid_".length));
      if (command === "settings") return { whisperModels: [{ name: "small", downloaded: true }] };
      if (command === "studyaid_stop_recording") return keep();
      if (command === "studyaid_stop_dictation") return "by bus";
    },
    { shouldMockEvents: true },
  );
  const kept: string[] = [];
  render(<Boxes kept={kept} />);
  const press = (name: string, at = 0) => act(async () => fireEvent.click((await screen.findAllByRole("button", { name }))[at]));
  const box = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
  return { asked, kept, press, box };
}

test("said after what was written, with the words to check underlined until they are changed", async () => {
  const { press, box, kept } = await open(() => ({ recording: "r1", heard, path: "/voice/taken/r1" }));
  await press("Start voice input");
  await press("Stop voice input");
  expect(box("answer").value).toBe("Well, I missed it.");
  expect(kept).toEqual(["r1"]);
  const underlined = () => [...document.querySelectorAll("u")].map(({ textContent }) => textContent);
  expect(underlined()).toEqual(["missed"]);
  fireEvent.change(box("answer"), { target: { value: "Well, I miss it." } });
  expect(underlined()).toEqual([]);
});

test("one microphone: opened for another box, what was said in the first one reaches it before", async () => {
  const { press, box, asked } = await open(() => ({ recording: "r1", heard, path: "" }));
  await press("Start voice input");
  await press("Start voice input");
  expect(asked).toEqual(["start_recording", "stop_recording", "start_recording"]);
  expect(box("answer").value).toBe("Well, I missed it.");
  await press("Stop voice input");
  expect(box("note").value).toBe("by bus");
});

test("a recording the server did not get is sent again when asked", async () => {
  let there = false;
  const { press, box, asked } = await open(() => {
    if (!there) throw { code: "unreachable" };
    return { recording: "r1", heard, path: "" };
  });
  await press("Start voice input");
  await press("Stop voice input");
  expect(box("answer").value).toBe("Well,");
  there = true;
  await press("Try again");
  expect(asked).toEqual(["start_recording", "stop_recording", "stop_recording"]);
  expect(box("answer").value).toBe("Well, I missed it.");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a take is said three times at most and never holds the student: the last one goes, also with nothing understood", async () => {
  let count = 0;
  const { press } = await open(() => ({ recording: `r${++count}`, heard: count === 1 ? heard : null, path: "" }));
  cleanup();
  let last: Said | null = null;
  function One() {
    const [said, setSaid] = useState<Said | null>(null);
    last = said;
    return <Take language="en-GB" said={said} onSaid={setSaid} unable="nothing records here" />;
  }
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <One />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  await press("Record");
  await press("Stop");
  screen.getByText("I missed it.");
  expect(isEnough(last)).toBe(true);
  await press("Say it again");
  await press("Stop");
  screen.getByText(/I understood nothing\. Say it again/);
  expect(isEnough(last)).toBe(false);
  await press("Say it again");
  await press("Stop");
  screen.getByText(/not held against you/);
  expect(isEnough(last)).toBe(true);
  expect(spokenOf(last!)).toMatchObject({ recordings: ["r3"], takes: 3 });
  for (const gone of ["Record", "Say it again"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();
  expect(screen.queryByText("nothing records here")).toBeNull();
});

test("the microphone never stays open without its Stop button: what was said is kept as the take becomes only to read", async () => {
  const { asked, press } = await open(() => ({ recording: "r1", heard, path: "" }));
  cleanup();
  const heardIt: Said[] = [];
  const take = (readOnly: boolean) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <Take language="en-GB" said={null} onSaid={(said) => heardIt.push(said)} readOnly={readOnly} />
      </QueryClientProvider>
    </I18nextProvider>
  );
  const { rerender, unmount } = render(take(false));
  await press("Record");
  await act(async () => rerender(take(true)));
  expect(asked).toEqual(["start_recording", "stop_recording"]);
  expect(heardIt.map(({ text }) => text)).toEqual(["I missed it."]);
  rerender(take(false));
  await press("Record");
  await act(async () => unmount());
  expect(asked.slice(2)).toEqual(["start_recording", "stop_recording"]);
});

test("every language has its first voice before any has its second, and what is paused comes last", () => {
  const tracks = [["de-DE", false], [null, true], ["en-US", true], ["ko-KR", true]].map(([targetLanguage, active]) => ({ targetLanguage, active }));
  const [first, second, third] = voicesFor({ tracks, courses: [] } as unknown as Curriculum);
  expect([first, second, third].map((name) => name.slice(0, 2))).toEqual(["en", "de", "en"]);
});
