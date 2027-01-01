// How a closed diagnostic shows its answers (GET /diagnostic-results): the
// summary at the top, the mark on each option and the grade of each open answer.

import type { DiagnosticResult } from "studyaid-client/api";

/** The counts of "7 of 10 right, 1 partly, 2 left blank" (the Work tab words them), without what could not be heard. */
export function resultsSummary(all: readonly DiagnosticResult[]): { right: number; total: number; partly: number; blank: number } {
  const results = all.filter((r) => (r.kind === "choice" ? !r.void : r.grade !== "void"));
  const right = results.filter((r) => (r.kind === "choice" ? r.chosen === r.correct : r.grade === "met")).length;
  const partly = results.filter((r) => r.kind === "open" && r.grade === "partly").length;
  const blank = results.filter((r) => (r.kind === "choice" ? r.chosen === null : r.grade === "blank")).length;
  return { right, total: results.length, partly, blank };
}

/** Whether some open answer is still being graded: the results are asked for again. */
export const grading = (results: readonly DiagnosticResult[] | undefined) => !!results?.some((r) => r.kind === "open" && r.grade === "pending");

/** The right option is "correct"; a chosen option that is not right is "wrong"; the rest, null. */
export function optionState(result: DiagnosticResult | undefined, index: number): "correct" | "wrong" | null {
  if (result?.kind !== "choice") return null;
  if (index === result.correct) return "correct";
  return index === result.chosen ? "wrong" : null;
}
