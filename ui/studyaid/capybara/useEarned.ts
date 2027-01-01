// What studying earned: a course finished, a unit done, a topic mastered. It is news once, and only where the exercise that
// earned it was closed: not on another PC, nor by what a diagnostic only placed.
import { useEffect, useMemo } from "react";
import { keep, kept } from "../../common/kept";
import { useRunningFlows } from "../data/live";
import type { Earned } from "../lib/earned";
import { markSeen, useUnseen } from "./useUnseen";

const CLOSED = "studyaid.closedHere";
const KEPT = 20;
const RECENT_MS = 2 * 24 * 60 * 60_000;

/** Keeps which exercises are closed from this PC. */
export function useClosedHere() {
  const closing = useRunningFlows().flatMap(({ flow, args }) => (flow === "close" ? [(args as { exerciseId: string }).exerciseId] : []));
  const ids = closing.join();
  useEffect(() => {
    if (ids) keep(CLOSED, [...new Set([...ids.split(","), ...(kept<string[]>(CLOSED) ?? [])])].slice(0, KEPT));
  }, [ids]);
}

/** Whether the last exercise on it was closed here, lately. */
const isHere = ({ by }: Earned) => !!by && !!kept<string[]>(CLOSED)?.includes(by.id) && Date.now() - Date.parse(by.date) < RECENT_MS;

/** Of what was earned, what is news. */
export function useEarned(name: string, earned: Earned[] | undefined): string[] {
  const unseen = useUnseen(name, useMemo(() => earned?.map(({ id }) => id), [earned]));
  return earned?.filter((each) => unseen.includes(each.id) && isHere(each)).map(({ id }) => id) ?? [];
}

/** What was earned elsewhere until now, by its name: an exercise closed here later on the same topics does not make it news. */
export function useEarnedElsewhere(earned: Record<string, Earned[]> | undefined) {
  useEffect(() => {
    for (const [name, facts] of Object.entries(earned ?? {})) markSeen(name, facts.filter((each) => !isHere(each)).map(({ id }) => id));
  }, [earned]);
}
