import {
  MAX_HABIT_MINUTES,
  SUGGESTED_PER_WEEK,
  type CadenceKind,
  type HabitDefinition,
  type Weekday,
} from "studyaid-client/habits";

/** The form as it is filled in: every answer of each cadence stays while another one is chosen. */
export interface HabitDraft {
  name: string;
  kind: CadenceKind;
  perWeek: number;
  days: Weekday[];
  minutes: number | null;
  cue: string;
  track: string;
  study: boolean;
  /** Until the student says whether it is study time, having a track says it. */
  studyChosen: boolean;
}

export const draftOf = (habit?: HabitDefinition): HabitDraft => ({
  name: habit?.name ?? "",
  kind: habit?.cadence.kind ?? "per_week",
  perWeek: habit?.cadence.kind === "per_week" ? habit.cadence.n : SUGGESTED_PER_WEEK,
  days: habit?.cadence.kind === "weekdays" ? habit.cadence.days : [1, 3, 5],
  minutes: habit?.minutes ?? null,
  cue: habit?.cue ?? "",
  track: habit?.track ?? "",
  study: habit?.study ?? false,
  studyChosen: habit !== undefined,
});

/** What the form says; `null` while something is missing or wrong. */
export function definitionOf(draft: HabitDraft): HabitDefinition | null {
  const { kind, perWeek, days, minutes, track, study } = draft;
  const name = draft.name.trim();
  const cue = draft.cue.trim();
  const minutesFit = minutes === null || (minutes >= 1 && minutes <= MAX_HABIT_MINUTES);
  if (!name || !minutesFit || (kind === "weekdays" && days.length === 0)) return null;
  return {
    name,
    cadence: kind === "daily" ? { kind } : kind === "weekdays" ? { kind, days } : { kind, n: perWeek },
    ...(minutes !== null && { minutes }),
    ...(cue && { cue }),
    ...(track && { track }),
    study,
  };
}
