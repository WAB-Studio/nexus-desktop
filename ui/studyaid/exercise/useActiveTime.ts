// The exercise's active time. The page only says that the student is at it, as they use it; the core counts and sends
// (studyaidSaves.ts). Whatever they use in the screen is the exercise's, the manual in its card too, and counts once.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ExerciseDetail } from "studyaid-client/api";
import { onActiveTime, reportActive, reportAway, type ActiveTime } from "../../api/studyaidSaves";
import { keys } from "../data/client";
import { useLatest } from "../lib/useLatest";
import { useNow } from "../lib/useNow";

/** Between two reports while it counts, and until it does. */
const REPORT_MS = 10_000;
const FIRST_MS = 1_000;
const USES = ["pointerdown", "pointermove", "keydown", "input", "wheel", "scroll"];

/** `recorded`: the seconds the server had. `counting`: whether the exercise's time counts at all. */
export function useActiveTime(exerciseId: string, counting: boolean, recorded: number) {
  const queries = useQueryClient();
  const [time, setTime] = useState<ActiveTime | null>(null);
  const active = counting && time?.since != null;
  const now = useNow(active);
  const latest = useLatest({ recorded, active });

  useEffect(() => {
    const listening = onActiveTime((time) => {
      if (time.exerciseId !== exerciseId) return;
      setTime(time);
      // Coming back to the exercise opens it where the student works once they worked in it.
      queries.setQueryData<ExerciseDetail>(keys.exercise(exerciseId), (detail) => detail && { ...detail, activeSeconds: Math.floor(time.seconds) });
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, [exerciseId, queries]);

  useEffect(() => {
    if (!counting) return;
    let reported = 0;
    const report = () => {
      // Of the window's own: a frame inside the page (the screen under review) with the focus is still the page.
      const here = document.visibilityState === "visible" && document.hasFocus();
      reported = here ? Date.now() : 0;
      (here ? reportActive(exerciseId, latest.current.recorded) : reportAway(exerciseId)).catch(() => {});
    };
    const onUse = () => {
      if (Date.now() - reported > (latest.current.active ? REPORT_MS : FIRST_MS)) report();
    };
    const stop = new AbortController();
    const { signal } = stop;
    for (const use of USES) window.addEventListener(use, onUse, { capture: true, passive: true, signal });
    window.addEventListener("focus", report, { signal });
    window.addEventListener("blur", report, { signal });
    document.addEventListener("visibilitychange", report, { signal });
    report();
    return () => {
      stop.abort();
      reportAway(exerciseId).catch(() => {});
    };
  }, [exerciseId, counting, latest]);

  // What the server had when the exercise was last asked for may count some of what runs: never over it.
  const counted = (time?.seconds ?? 0) + (active ? Math.max(0, now - time.since!) / 1000 : 0);
  const seconds = Math.max(recorded, counted);
  return { active, minutes: Math.floor(seconds / 60) };
}
