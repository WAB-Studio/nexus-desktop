import type { TestId, TestsView } from "studyaid-client/api";

/** What the tests panel shows. */
export type RunView = "tests" | "output" | "terminal";

export const sameTest = (a: TestId | null, b: TestId) => a?.classname === b.classname && a.name === b.name;

/** Running shows the live output; a full run that left no report stays there, unless it was cut and the tests
 * say why; a run alone shows its card. */
export function afterRun(view: RunView, running: boolean, tests: TestsView | null, error: string | null, alone: TestId | null): RunView {
  if (running || error) return "output";
  if (alone) return "tests";
  if (tests?.last) return tests.last.junit || tests.last.stopped ? "tests" : "output";
  return view;
}
