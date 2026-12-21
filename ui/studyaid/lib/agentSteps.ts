// The steps of an agent turn (thinking, a search, reading a file, writing a
// proposal), built from its `activity` events: a new step number starts a step,
// the same number updates its text (a detail, the size written so far).

export interface Step {
  /** Its place in the turn, from 1: unique, unlike `step`, since one turn can run the agent more than once. */
  id: number;
  /** The server's number for the step, counted per agent run (the rewrite of a held draft counts from 1 again). */
  step?: number;
  text: string;
  startedAt: number;
  /** Set when the next step starts or the reply text begins. */
  endedAt?: number;
}

/** The server sends this text as is for a thinking block; the screen shows it translated. */
export const THINKING = "Thinking…";

export function addActivity(steps: Step[], a: { text: string; step?: number }, now: number): Step[] {
  const last = steps.at(-1);
  if (last && !last.endedAt) {
    // An update of the current step, or one more thinking block right after another.
    if ((a.step !== undefined && a.step === last.step) || (a.step === undefined && a.text.split(/[…:]/)[0] === last.text.split(/[…:]/)[0]))
      return [...steps.slice(0, -1), { ...last, text: a.text }];
    if (a.text === THINKING && last.text === THINKING) return steps;
  }
  const closed = closeSteps(steps, now);
  return [...closed, { id: (last?.id ?? 0) + 1, ...(a.step !== undefined && { step: a.step }), text: a.text, startedAt: now }];
}

/** Ends the current step: the reply text began, or the turn ended. */
export function closeSteps(steps: Step[], now: number): Step[] {
  const last = steps.at(-1);
  return last && !last.endedAt ? [...steps.slice(0, -1), { ...last, endedAt: now }] : steps;
}

/** "0:42", "1:05" for a duration in milliseconds; "" under a second. */
export function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 1) return "";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
