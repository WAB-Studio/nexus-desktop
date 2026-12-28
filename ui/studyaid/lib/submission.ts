import type { ExerciseEvent } from "studyaid-client/api";
import type { PartReport, PartStatus, Submission } from "studyaid-client/exercise";

/** Whether the student reported the part and was right: it counts for nothing, so there is nothing to answer. */
export const isVoid = (reports: readonly PartReport[], part: string) => reports.some((report) => report.part === part && report.verdict !== "stands");

/** Nothing left to do in it: met, or void after the student's report. */
const settled = (status?: PartStatus) => status === "met" || status === "void";

/** A part the student cannot change now: everything while it is graded, and a part the submission already settled. */
export const locked = (s: Submission | null, part: string) =>
  !!s && (s.state === "grading" || (s.state === "feedback" && settled(s.parts.find((p) => p.part === part)?.status)));

/** Feedback with every part settled: nothing to revise, only to close. */
export const allMet = (s: Submission | null) => !!s && s.state === "feedback" && s.parts.every((p) => settled(p.status));

/** Whether the revision's capture of `part` could not be read, and if so whether the grade that stands is a capture's. */
export const unreadableRevision = (s: Submission | null, part: string): "graded" | "unanswered" | undefined | false => {
  const p = s?.parts.find((x) => x.part === part);
  return p?.unreadable && (p.capture !== undefined ? "graded" : "unanswered");
};

export const solutionViewed = (events: ExerciseEvent[]) => events.some((e) => e.type === "solution_viewed");

/** The id of a part's place in the Work tab. */
export const partAnchor = (part: string) => `part-${part}`;
