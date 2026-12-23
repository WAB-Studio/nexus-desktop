import type { TestsView } from "studyaid-client/api";
import { expect, test } from "vitest";
import { afterRun } from "./testRun";

test("a run cut by its time shows its verdict, and one that broke, what it printed", () => {
  const after = (last: object) => afterRun("output", false, { last } as unknown as TestsView, null, null);
  expect(after({ junit: false, stopped: "time" })).toBe("tests");
  expect(after({ junit: false })).toBe("output");
});
