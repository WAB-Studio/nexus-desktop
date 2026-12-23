// @vitest-environment jsdom
// A statement's tables are a graded answer: what is typed in them must reach it, whole and exact.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Activity, useState } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import i18n from "../i18n";
import { PartAnswerContext, usePartAnswer } from "./FillableTable";
import { StudyMarkdown } from "./StudyMarkdown";

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  return i18n.changeLanguage("en");
});
afterEach(cleanup);

let final = "";
let show: (shown: boolean) => void;

function Part({ statement }: { statement: string }) {
  const [saved, setSaved] = useState(final);
  const { answer, tableAnswer } = usePartAnswer(saved, false, (text) => setSaved((final = text)));
  return (
    <PartAnswerContext value={answer}>
      <StudyMarkdown text={statement} math />
      {!tableAnswer && <textarea aria-label="own box" defaultValue={saved} />}
    </PartAnswerContext>
  );
}

function View(props: { statement: string }) {
  const [shown, setShown] = useState(true);
  show = setShown;
  return (
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <Activity mode={shown ? "visible" : "hidden"}>
          <Part {...props} />
        </Activity>
      </MemoryRouter>
    </I18nextProvider>
  );
}

const open = async (statement: string, saved = "") => {
  final = saved;
  await act(async () => render(<View statement={statement} />));
};
const write = (name: string, value: string) => fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

const COSTS = "| Question | Change 1 |\n|---|---|\n| **Cost:** how much? | ___ |";
const RISKS = "| Risk | Answer |\n|---|---|\n| Data | |";

test("the tables are the answer, saved as typed, also after the view was hidden", async () => {
  await open(`Answer.\n\n${COSTS}\n\nAnd:\n\n${RISKS}`);
  expect(screen.queryByRole("textbox", { name: "own box" })).toBeNull();
  write("Cost: how much?, Change 1", "Weeks | every query");
  const costs = "| Question | Change 1 |\n| --- | --- |\n| Cost: how much? | Weeks \\| every query |";
  expect(final).toBe(costs);

  await act(async () => show(false));
  await act(async () => show(true));
  write("Data, Answer", "none");
  expect(final).toBe(`${costs}\n\n| Risk | Answer |\n| --- | --- |\n| Data | none |`);
});

test("an answer already written in the box keeps its box, and the table is only a table", async () => {
  await open(COSTS, "Change 1: one way");
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "own box" }).value).toBe("Change 1: one way");
});

test("a cell in maths is saved as written, and an answer saved as its plain text is still read, with the other tables", async () => {
  const reads = "| Size | Reads |\n|---|---|\n| 10 | |\n| $n$ | |";
  const risks = "| Risk | Answer |\n| --- | --- |\n| Data | none |";
  await open(`${reads}\n\n${RISKS}`, `| Size | Reads |\n| --- | --- |\n| 10 | 30 |\n| nnn |   |\n\n${risks}`);
  // Until KaTeX arrives the cell shows as it is written.
  await waitFor(() => expect(document.querySelectorAll("td .katex")).toHaveLength(1));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "10, Reads" }).value).toBe("30");
  expect(final).toBe(`| Size | Reads |\n| --- | --- |\n| 10 | 30 |\n| $n$ |   |\n\n${risks}`);
  write("$n$, Reads", "3n");
  expect(final).toContain("| $n$ | 3n |");
});
