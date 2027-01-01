import { useEffect, useState } from "react";
import { useMatches } from "react-router";
import { useLink, useNewsListener, useRunningFlows } from "../data/live";
import { underWay, useGeneration } from "../generation/useGeneration";
import type { Screen } from "../routes";
import type { LogoState } from "./LivingLogo";

const IDLE_MS = 5 * 60_000;
const READY_MS = 10_000;
/** Something to read or to do is there. */
const READY = new Set(["exercise_generated", "work_reviewed", "syllabus_proposal", "manual_written", "art_drawn"]);
/** Where the student reads or recalls, nothing blinks over it. */
const QUIET = new Set(["manual", "review", "path"]);
const INPUTS = ["pointermove", "pointerdown", "keydown", "wheel"];

/** Whether nobody has touched anything for a while. */
function useIdle() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), IDLE_MS);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    for (const input of INPUTS) window.addEventListener(input, wake, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      for (const input of INPUTS) window.removeEventListener(input, wake, { capture: true });
    };
  }, []);
  return idle;
}

/** What the logo in the header tells. */
export function useLogoState(): LogoState {
  const { name } = useMatches().at(-1)!.handle as Screen;
  const idle = useIdle();
  const up = useLink().state === "up";
  const working = useRunningFlows().length + underWay(useGeneration().data).length > 0;
  const [ready, setReady] = useState(false);
  useNewsListener(({ type }) => READY.has(type) && setReady(true));
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setReady(false), READY_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  if (QUIET.has(name)) return "still";
  if (ready) return "ready";
  if (idle) return "asleep";
  return up && working ? "working" : "calm";
}
