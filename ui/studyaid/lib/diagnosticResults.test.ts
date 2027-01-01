import { describe, expect, it } from "vitest";
import type { DiagnosticResult } from "studyaid-client/api";
import { grading, optionState, resultsSummary } from "./diagnosticResults";

const r = (chosen: number | null, correct: number): DiagnosticResult => ({ part: "a", kind: "choice", chosen, correct, explain: "" });
const open = (grade: Extract<DiagnosticResult, { kind: "open" }>["grade"]): DiagnosticResult => ({ part: "w", kind: "open", answer: "x", criteria: [], grade });

describe("diagnostic results", () => {
  it("summarizes right, partly right and blank answers, open ones included", () => {
    expect(resultsSummary([r(1, 1), r(0, 2), r(null, 0)])).toEqual({ right: 1, total: 3, partly: 0, blank: 1 });
    expect(resultsSummary([r(1, 1), open("met"), open("partly")])).toEqual({ right: 2, total: 3, partly: 1, blank: 0 });
    expect(grading([r(1, 1), open("pending")])).toBe(true);
  });

  it("leaves out what could not be heard", () => {
    expect(resultsSummary([r(1, 1), { ...r(null, 0), void: true } as DiagnosticResult, open("void")])).toEqual({ right: 1, total: 1, partly: 0, blank: 0 });
  });

  it("marks the right option and a wrong chosen one", () => {
    expect([0, 1, 2].map((i) => optionState(r(0, 2), i))).toEqual(["wrong", null, "correct"]);
    expect([0, 1].map((i) => optionState(r(null, 1), i))).toEqual([null, "correct"]);
    expect(optionState(undefined, 0)).toBeNull();
  });
});
