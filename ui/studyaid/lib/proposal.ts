// The course designer's proposals: what is still waiting, what each one touches and its values as the student reads them.

import type { TFunction } from "i18next";
import type { CurriculumAgentState, CurriculumProposal } from "studyaid-client/api";
import i18n from "../i18n";

/** The designer's proposals still waiting for Apply or Dismiss, as one id; null when there are none. */
export const pendingOf = (s: CurriculumAgentState | undefined) =>
  [s?.proposal && !s.proposal.stale && s.proposal.id, s?.profileProposal && !s.profileProposal.stale && s.profileProposal.id, s?.habitProposal?.id].filter(Boolean).join(":") || null;

/** Courses the proposal adds or changes, in diff order. */
export const coursesTouched = (p: CurriculumProposal) => [
  ...new Set(p.diff.changes.flatMap((c) => (c.kind !== "track" && "course" in c && c.course ? [c.course] : []))),
];

/** A field value as the student reads it: kinds as "kind weight", settings as "key: value", the rest as text. */
export function showValue(v: unknown): string {
  if (v === undefined || v === null) return "—";
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" && "kind" in x ? `${(x as { kind: string }).kind} ${(x as { weight: number }).weight}` : showValue(x))).join(", ") || i18n.t("proposal.default", { ns: "settings" });
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${showValue(x)}`).join(" · ") || i18n.t("proposal.none", { ns: "settings" });
  return String(v);
}

/** Examples for the empty chat, from the student's own courses. */
export function designerExamples(t: TFunction, tracks: { name: string }[]): string[] {
  const first = tracks[0]?.name;
  if (!first) return [t("curriculumAgent.example.firstCourse")];
  return [t("curriculumAgent.example.addTopic", { track: first }), t("curriculumAgent.example.pause", { track: first }), t("curriculumAgent.example.newCourse")];
}
