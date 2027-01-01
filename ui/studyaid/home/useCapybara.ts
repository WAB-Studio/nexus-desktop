// The home has one capybara that is its own, in one place at a time: first where an exercise is on its way and there is none
// to do, then the week, as the day dresses it or with the oranges of a week met.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, keys } from "../data/client";
import { underWay, useGeneration } from "../generation/useGeneration";
import { useExercises } from "./useExercises";

const COSTUMES: Record<string, string> = { "1-1": "party", "10-31": "pumpkin" };

export function useCapybara() {
  const { data: exercises } = useExercises();
  const { data: week } = useQuery({ queryKey: keys.weekly, queryFn: api.weekly });
  const waits = underWay(useGeneration().data).length > 0 && !!exercises?.open.every(({ onHold }) => onHold);
  // It comes up from the water once the exercise is there.
  const [dives, setDives] = useState(waits);
  if (waits && !dives) setDives(true);
  const today = new Date();
  const wears = COSTUMES[`${today.getMonth() + 1}-${today.getDate()}`];
  return {
    dives: dives && { phase: waits ? ("under" as const) : undefined, onEnd: () => setDives(false) },
    wears: dives ? undefined : wears,
    oranges: !dives && !wears && week?.met ? week.tracks.reduce((sum, { done }) => sum + done, 0) : 0,
  };
}
