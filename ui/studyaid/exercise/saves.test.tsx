// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { ReactNode } from "react";
import { afterEach, expect, test } from "vitest";
import type { ExerciseDetail } from "studyaid-client/api";
import { keys } from "../data/client";
import { queryClient } from "../data/query";
import { editFile, flushWork, openFile } from "../data/saves";
import type { Edit, OpenedFile } from "../platform";
import { ExerciseContext, type ExerciseScreen } from "./contracts";
import { useFile, useJsonFile } from "./files";

afterEach(() => {
  cleanup();
  queryClient.clear();
});

const FILE = { exerciseId: "loops", path: "work.json" };

/** The core, which answers each command when the test says. */
function fakeCore() {
  const asked: { command: string; args: unknown; answer: (value?: unknown) => void; refuse: () => void }[] = [];
  mockIPC(
    (command, args) =>
      command.startsWith("studyaid_") &&
      new Promise((answer, reject) =>
        asked.push({ command, args, answer, refuse: () => reject({ code: "refused", detail: { status: 413, message: "Too large" } }) }),
      ),
  );
  const next = async (command: string) => {
    await act(async () => {});
    const at = asked.findIndex((one) => one.command === command);
    expect(asked.map((one) => one.command)).toContain(command);
    return asked.splice(at, 1)[0];
  };
  return { asked, next };
}
const contentOf = (args: unknown) => (args as { edit: Edit }).edit.content;

test("edits reach the core one at a time and the newest last; nothing is read or sent before them", async () => {
  const core = fakeCore();
  for (const content of ["a", "ab", "abc"]) void editFile({ ...FILE, content, version: "v1" });
  void openFile(FILE);
  const flushed = flushWork("loops");
  const first = await core.next("studyaid_edit_file");
  expect(contentOf(first.args)).toBe("a");
  expect(core.asked).toEqual([]);
  first.answer();
  const last = await core.next("studyaid_edit_file");
  expect(contentOf(last.args)).toBe("abc");
  expect(core.asked).toEqual([]);
  last.answer();
  (await core.next("studyaid_open_file")).answer({ content: "abc", version: "v1" });
  (await core.next("studyaid_flush_work")).answer();
  await flushed;
});

test("an edit the core could not take is handed over again before anything goes on over the work", async () => {
  const core = fakeCore();
  const edited = editFile({ ...FILE, content: "a", version: null });
  (await core.next("studyaid_edit_file")).refuse();
  await expect(edited).rejects.toThrow("Too large");
  const flushed = flushWork("loops");
  (await core.next("studyaid_edit_file")).refuse();
  await expect(flushed).rejects.toThrow("Too large");
  expect(core.asked).toEqual([]);
  void flushWork("another");
  (await core.next("studyaid_flush_work")).answer();
  void flushWork("loops");
  (await core.next("studyaid_edit_file")).answer();
  await core.next("studyaid_flush_work");
});

const inExercise = (part: ReactNode) =>
  render(
    <QueryClientProvider client={queryClient}>
      <ExerciseContext value={{ detail: { exercise: { id: "loops" } } as ExerciseDetail } as ExerciseScreen}>{part}</ExerciseContext>
    </QueryClientProvider>,
  );

test("what is typed while a file is read again stays, and is saved over the text it was written on", async () => {
  const core = fakeCore();
  let write = (_text: string) => {};
  function Box() {
    const { text, edit } = useFile("work.json");
    write = edit;
    return <p>{text ?? "reading"}</p>;
  }
  inExercise(<Box />);
  const opened: OpenedFile = { content: "one", version: "v1" };
  (await core.next("studyaid_open_file")).answer(opened);
  await screen.findByText("one");

  act(() => void queryClient.invalidateQueries({ queryKey: keys.exercises }));
  const again = await core.next("studyaid_open_file");
  act(() => write("one more"));
  // At once: a box that shows its old text for a moment loses the cursor's place.
  screen.getByText("one more");
  again.answer({ content: "from another computer", version: "v2" });
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  screen.getByText("one more");
  const edited = await core.next("studyaid_edit_file");
  edited.answer();
  expect((edited.args as { edit: Edit }).edit).toEqual({ ...FILE, content: "one more", version: "v1" });
});

test("a JSON file's parts keep being the same objects while it is written, and one that can't be read is never written", async () => {
  const core = fakeCore();
  type Work = { parts: { final: string }[] };
  let work: ReturnType<typeof useJsonFile<Work>>;
  const parse = (raw: unknown) => raw as Work;
  function Parts() {
    work = useJsonFile("work.json", parse);
    return <p>{work.invalid ?? work.value?.parts.map(({ final }) => final).join()}</p>;
  }
  inExercise(<Parts />);
  (await core.next("studyaid_open_file")).answer({ content: `{"parts":[{"final":"a"},{"final":"b"}],"later":1}`, version: "v1" });
  await screen.findByText("a,b");
  const kept = work!.value!.parts[1];
  act(() => work.update((value) => ({ ...value, parts: [{ final: "A" }, value.parts[1]] })));
  screen.getByText("A,b");
  expect(work!.value!.parts[1]).toBe(kept);
  const edit = await core.next("studyaid_edit_file");
  edit.answer();
  expect(contentOf(edit.args)).toBe(`${JSON.stringify({ parts: [{ final: "A" }, { final: "b" }], later: 1 }, null, 2)}\n`);

  act(() => void queryClient.setQueryData(keys.file("loops", "work.json"), { content: "{", version: "v2" }));
  await screen.findByText(/work\.json/);
  act(() => work.update(() => ({ parts: [] })));
  await act(async () => {});
  expect(core.asked).toEqual([]);
});
