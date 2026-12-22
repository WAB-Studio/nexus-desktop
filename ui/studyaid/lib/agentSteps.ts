// The steps of an agent turn (thinking, a search, reading a file, writing a proposal), built from its `activity` events:
// a new step number starts a step, the same number says more of it (what the tool works on, the size written so far).

import type { TFunction } from "i18next";

/** What the agent is doing. */
export interface Activity {
  /** Counted per run of the agent, from 1; one turn can run it more than once. */
  step?: number;
  /** The tool's name; null while it thinks. */
  tool: string | null;
  /** What the tool works on: a search, a page, a file. */
  detail?: string;
  /** How much of what the tool takes is written. */
  chars?: number;
}

export interface Step extends Activity {
  /** Its place in the turn, from 1: unique, unlike `step`. */
  id: number;
  startedAt: number;
  /** Set when the next step starts or the reply text begins. */
  endedAt?: number;
}

export function addActivity(steps: Step[], a: Activity, now: number): Step[] {
  const last = steps.at(-1);
  if (last && !last.endedAt && a.tool === last.tool) {
    // One thinking block right after another is the same step.
    if (a.tool === null) return steps;
    if (a.step === last.step) return [...steps.slice(0, -1), { ...last, detail: a.detail, chars: a.chars }];
  }
  return [...closeSteps(steps, now), { ...a, id: (last?.id ?? 0) + 1, startedAt: now }];
}

/** Ends the current step: the reply text began, or the turn ended. */
export function closeSteps(steps: Step[], now: number): Step[] {
  const last = steps.at(-1);
  return last && !last.endedAt ? [...steps.slice(0, -1), { ...last, endedAt: now }] : steps;
}

/** Each tool's key under `activity.tools`. */
const TOOLS: Record<string, string> = {
  WebSearch: "webSearch",
  web_search: "webSearch",
  WebFetch: "webFetch",
  web_fetch: "webFetch",
  Read: "read",
  Glob: "glob",
  Grep: "grep",
  Write: "write",
  Edit: "write",
  Skill: "skill",
  verify_math: "verifyMath",
  propose_curriculum: "proposeCurriculum",
  edit_fields: "editFields",
  propose_profile: "proposeProfile",
  redraw_logo: "drawLogo",
  // The server's own step: the reply is read before it is shown.
  reply: "reply",
};

/** The step as the student reads it, with the `settings` namespace's `t`. */
export function stepText(t: TFunction, { tool, detail, chars }: Activity): string {
  if (tool === null) return t("activity.thinking");
  const label = t(`activity.tools.${TOOLS[tool] ?? "other"}`);
  if (detail) return t("activity.detail", { label, detail });
  return chars ? t("activity.size", { label, size: Math.round(chars / 1000) }) : t("activity.running", { label });
}

/** "0:42", "1:05" for a duration in milliseconds; "" under a second. */
export function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 1) return "";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
