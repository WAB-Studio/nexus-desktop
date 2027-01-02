// @vitest-environment jsdom
// What the student says is graded or sent: nothing of it is lost, and it reaches its box, after what was written, whatever
// happens meanwhile.
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { Heard } from "studyaid-client/recordings";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { fakeWeb } from "../../testing/fakePlatform";
import { ExerciseContext, type ExerciseScreen } from "../exercise/contracts";
import { SpeechPart } from "../exercise/work/SpeechPart";
import { parseWork, type Part } from "../exercise/work/workFile";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import type { Recording } from "../platform";
import { DictatedBox } from "./Dictated";
import { cutAt, sendLeft } from "./recording";
import { SpokenBox } from "./SpokenBox";
import { isEnough, spokenOf, Take, type Said } from "./Take";

beforeAll(() => i18n.changeLanguage("en"));
beforeEach(() => void (URL.createObjectURL = () => "blob:mine"));
afterEach(() => {
  cleanup();
  queryClient.clear();
});

const word = (word: string, probability = 0.9) => ({ word, probability });
const heard: Heard = { model: "small", text: " I missed it.", pauses: 0, seconds: 1, words: [word(" I"), word(" missed", 0.6), word(" it.")] };

const shown = (children: ReactNode) => (
  <I18nextProvider i18n={i18n}>
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  </I18nextProvider>
);

/** The server hears `words` in what it is told has ended; `null`, nobody can. */
function server(words: () => Heard | null = () => heard) {
  const fake = fakeWeb((path) => (path.endsWith("/end") ? { heard: words() } : null));
  const puts = () => fake.sent.filter((one) => one.startsWith("PUT")).map((one) => one.replace(/\d{8}-\d{6}-\w{6}/, "r"));
  return Object.assign(fake, { puts });
}
const press = (name: string, at = 0) => act(async () => fireEvent.click((await screen.findAllByRole("button", { name }))[at]));
const box = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });

function Boxes({ recorded = [], readOnly }: { recorded?: string[]; readOnly?: boolean }) {
  const [answer, setAnswer] = useState("Well,");
  const [note, setNote] = useState("");
  return (
    <>
      <SpokenBox place="answer" aria-label="answer" value={answer} readOnly={readOnly} onChange={setAnswer} language="en-GB" onRecorded={(recording) => recorded.push(recording)} />
      <DictatedBox place="note" aria-label="note" value={note} disabled={readOnly} onChange={setNote} />
    </>
  );
}

test("said after what was written, with the words to check underlined until they are changed", async () => {
  const { say, kept } = server();
  const recorded: string[] = [];
  render(shown(<Boxes recorded={recorded} />));
  await press("Start voice input");
  await say(2);
  const [id] = kept.keys();
  await press("Stop voice input");
  expect(box("answer").value).toBe("Well, I missed it.");
  expect(recorded).toEqual([id]);
  const underlined = () => [...document.querySelectorAll("u")].map(({ textContent }) => textContent);
  expect(underlined()).toEqual(["missed"]);
  fireEvent.change(box("answer"), { target: { value: "Well, I miss it." } });
  expect(underlined()).toEqual([]);
  // The server has it: nothing is left here.
  expect(kept.size).toBe(0);
});

test("one microphone: opened for another box, what was said in the first one reaches it before", async () => {
  const { say, sent } = server();
  render(shown(<Boxes />));
  await press("Start voice input");
  await say(2);
  await press("Start voice input");
  expect(box("answer").value).toBe("Well, I missed it.");
  await say(2);
  await press("Stop voice input");
  expect(box("note").value).toBe("I missed it.");
  // Of a dictation only the words were wanted.
  expect(sent.filter((one) => one.startsWith("DELETE"))).toHaveLength(1);
});

test("a long turn goes up by blocks cut at its pauses while it is said, and each is kept until the server has it", async () => {
  const { say, puts, blocks } = server();
  render(shown(<Boxes />));
  await press("Start voice input");
  await say(13);
  await say(0.6, false);
  expect(puts()).toEqual([]);
  expect(blocks.size).toBe(1);
  await say(3);
  expect(puts()).toEqual(["PUT /api/speech/recordings/r/0?language=en-GB"]);
  await press("Stop voice input");
  expect(puts()).toHaveLength(2);
  expect(blocks.size).toBe(0);
});

test("a block ends in a silence, or at the most it may last, and never leaves a tail too short to be heard", () => {
  const frames = (...parts: [seconds: number, loud: boolean][]) => parts.flatMap(([seconds, loud]) => Array.from({ length: seconds * 50 }, (_, at) => (!loud ? 1e-7 : at % 10 < 6 ? 0.05 : 5e-4)));
  expect(cutAt(frames([5, true], [1, false], [7, true]))).toBeUndefined();
  expect(cutAt(frames([13, true], [0.4, false], [0.5, true]))).toBeUndefined();
  const cut = cutAt(frames([13, true], [0.4, false], [1.2, true]))! / 50;
  expect(cut > 13 && cut < 13.4).toBe(true);
  expect(cutAt(frames([20, true]))).toBeUndefined();
  expect(cutAt(frames([25, true]))).toBeLessThanOrEqual(24 * 50);
});

test("what did not get there is kept and sent again when asked, and spends no take", async () => {
  let online = false;
  const fake = fakeWeb((path) => {
    if (!online) throw { code: "unreachable" };
    return path.endsWith("/end") ? { heard } : null;
  });
  let last: Said | null = null;
  function One() {
    const [said, setSaid] = useState<Said | null>(null);
    last = said;
    return <Take place="take" language="en-GB" said={said} onSaid={setSaid} />;
  }
  render(shown(<One />));
  await press("Record");
  await fake.say(2);
  await press("Stop");
  expect(last).toBeNull();
  expect(fake.blocks.size).toBe(1);
  screen.getByText(/saved here, but it did not reach the server/);
  online = true;
  await press("Try again");
  expect(last).toMatchObject({ takes: 1, text: "I missed it." });
  expect(fake.blocks.size + fake.kept.size).toBe(0);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("what nobody could hear writes itself once a computer hears it", async () => {
  let can = false;
  const { say, kept, news } = server(() => (can ? heard : null));
  render(shown(<Boxes />));
  await press("Start voice input");
  await say(2);
  await press("Stop voice input");
  const [recording] = kept.keys();
  screen.getByText(/saved, and not written down yet/);
  can = true;
  await news({ event: "recording_heard", data: { recording } });
  expect(box("answer").value).toBe("Well, I missed it.");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("what was being said when the page closed goes up by itself, and waits for the student where it was said", async () => {
  const { kept, blocks, puts } = server();
  const left: Recording = { id: "20270101-100000-abcdef", place: "note", language: "es", dictation: true, blocks: 2, seconds: 15 };
  kept.set(left.id, left);
  // The first one had got there.
  blocks.add(`${left.id}/1`);
  render(shown(<Boxes />));
  await act(sendLeft);
  expect(puts()).toEqual(["PUT /api/speech/recordings/r/1?language=es&dictation=1"]);
  expect(box("note").value).toBe("");
  await press("Try again");
  expect(box("note").value).toBe("I missed it.");
  expect(kept.size).toBe(0);
});

test("a take is said three times at most and never holds the student: the last one goes, also with nothing understood", async () => {
  let count = 0;
  const { say } = server(() => (++count === 1 ? heard : { ...heard, text: "", words: [] }));
  let last: Said | null = null;
  function One() {
    const [said, setSaid] = useState<Said | null>(null);
    last = said;
    return <Take place="take" language="en-GB" said={said} onSaid={setSaid} unable="nothing records here" />;
  }
  render(shown(<One />));
  const saying = async (name: string) => {
    await press(name);
    await say(2);
    await press("Stop");
  };
  await saying("Record");
  screen.getByText("I missed it.");
  expect(isEnough(last)).toBe(true);
  await saying("Say it again");
  screen.getByText(/I understood nothing\. Say it again/);
  expect(isEnough(last)).toBe(false);
  await saying("Say it again");
  screen.getByText(/not held against you/);
  expect(isEnough(last)).toBe(true);
  expect(spokenOf(last!)).toMatchObject({ recordings: [last!.recording], takes: 3 });
  for (const gone of ["Record", "Say it again"]) expect(screen.queryByRole("button", { name: gone })).toBeNull();
  expect(screen.queryByText("nothing records here")).toBeNull();
});

test("the microphone never stays open without its Stop button: what was said is kept as the take becomes only to read", async () => {
  const { say, puts } = server();
  const heardIt: Said[] = [];
  const take = (readOnly: boolean) => shown(<Take place="take" language="en-GB" said={null} onSaid={(said) => heardIt.push(said)} readOnly={readOnly} />);
  const { rerender, unmount } = render(take(false));
  await press("Record");
  await say(2);
  await act(async () => rerender(take(true)));
  expect(heardIt.map(({ text }) => text)).toEqual(["I missed it."]);
  rerender(take(false));
  await press("Record");
  await say(2);
  await act(async () => unmount());
  expect(puts()).toHaveLength(2);
});

test("no box keeps the microphone once it takes no answer: it stops, and what was said reaches it", async () => {
  const { say } = server();
  const { rerender } = render(shown(<Boxes />));
  for (const [at, name, text] of [[0, "answer", "Well, I missed it."], [1, "note", "I missed it."]] as const) {
    await press("Start voice input", at);
    await say(2);
    await act(async () => rerender(shown(<Boxes readOnly />)));
    expect(box(name).value).toBe(text);
    rerender(shown(<Boxes />));
  }
});

test("a part's answer that was being said as the computer went is its answer; said as the part closed, it is kept and not used", async () => {
  let can = true;
  const { say, kept } = server(() => (can ? heard : null));
  const [said] = parseWork({ parts: [{ id: "a", input: "speech", ask: "Say it" }] }).parts;
  let answer = said;
  const part = (readOnly: boolean, closed = false) =>
    shown(
      <ExerciseContext value={{ closed, detail: { exercise: { id: "talk" }, reports: [], submission: null, targetLanguage: "en" } } as unknown as ExerciseScreen}>
        <MemoryRouter>
          <SpeechPart part={answer} typing={null} over={closed} readOnly={readOnly} onChange={(change: (part: Part) => Part) => !closed && !!(answer = change(answer))} />
        </MemoryRouter>
      </ExerciseContext>,
    );
  const { rerender } = render(part(false));
  await press("Record");
  await say(2);
  rerender(part(true));
  await press("Stop");
  expect(answer).toMatchObject({ final: "I missed it.", takes: 1 });
  expect(kept.size).toBe(0);

  // Nobody hears the next one yet: it is saved, which is not that nothing was understood.
  can = false;
  rerender(part(false));
  await press("Say it again");
  await say(2);
  await press("Stop");
  rerender(part(true));
  screen.getByText(/saved, and not written down yet/);
  expect(screen.queryByText(/I understood nothing/)).toBeNull();

  can = true;
  rerender(part(false));
  await press("Say it again");
  await say(2);
  await act(async () => rerender(part(true, true)));
  expect(answer.final).toBe("");
  expect(kept.size).toBe(2);
});
