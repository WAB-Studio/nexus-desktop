import { useEffect, useState } from "react";
import { keep, kept } from "../../common/kept";

const keyOf = (name: string) => `studyaid.seen.${name}`;

/** What this PC has shown; null before the first time. */
export const seenOf = (name: string) => kept<string[]>(keyOf(name));

/** From now on they are not news. */
export function markSeen(name: string, facts: string[]) {
  const seen = seenOf(name);
  if (!seen || facts.some((fact) => !seen.includes(fact))) keep(keyOf(name), [...new Set([...(seen ?? []), ...facts])]);
}

/** Of `facts` (the ids of what happened), those this PC had not seen when the screen opened: each is news once. The first
 * time of all, what is already there is not. */
export function useUnseen(name: string, facts: string[] | undefined): string[] {
  const [before, setBefore] = useState(() => seenOf(name));
  if (!before && facts) setBefore(facts);
  useEffect(() => {
    if (facts) markSeen(name, facts);
  }, [name, facts]);
  return (before && facts?.filter((fact) => !before.includes(fact))) ?? [];
}
