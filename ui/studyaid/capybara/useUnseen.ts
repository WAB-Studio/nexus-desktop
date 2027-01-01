import { useEffect, useMemo, useState } from "react";
import { keep, kept } from "../../common/kept";

const keyOf = (name: string) => `studyaid.seen.${name}`;

/** From now on they are not news. */
export function markSeen(name: string, facts: string[]) {
  const seen = kept<string[]>(keyOf(name));
  if (!seen || facts.some((fact) => !seen.includes(fact))) keep(keyOf(name), [...new Set([...(seen ?? []), ...facts])]);
}

const useSeenBy = (name: string, facts: string[] | undefined) =>
  useEffect(() => {
    if (facts) markSeen(name, facts);
  }, [name, facts]);

/** Whether this PC had already shown this, as the screen opened. */
export function useSeen(name: string, fact: string): boolean {
  const [seen] = useState(() => !!kept<string[]>(keyOf(name))?.includes(fact));
  useSeenBy(name, useMemo(() => [fact], [fact]));
  return seen;
}

/** Of `facts` (the ids of what happened), those this PC had not seen when the screen opened: each is news once. The first
 * time of all, what is already there is not. */
export function useUnseen(name: string, facts: string[] | undefined): string[] {
  const [before, setBefore] = useState(() => kept<string[]>(keyOf(name)));
  if (!before && facts) setBefore(facts);
  useSeenBy(name, facts);
  return (before && facts?.filter((fact) => !before.includes(fact))) ?? [];
}
