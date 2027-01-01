import { useEffect, useMemo, useState } from "react";
import { keep, kept } from "../../common/kept";

const keyOf = (name: string) => `studyaid.seen.${name}`;

function useSeenBy(key: string, facts: string[] | undefined) {
  useEffect(() => {
    const seen = kept<string[]>(key);
    if (facts && (!seen || facts.some((fact) => !seen.includes(fact)))) keep(key, [...new Set([...(seen ?? []), ...facts])]);
  }, [key, facts]);
}

/** Whether this PC had already shown this, as the screen opened. */
export function useSeen(name: string, fact: string): boolean {
  const [seen] = useState(() => !!kept<string[]>(keyOf(name))?.includes(fact));
  useSeenBy(keyOf(name), useMemo(() => [fact], [fact]));
  return seen;
}

/** Of `facts` (the ids of what happened), those this PC had not seen when the screen opened: each is news once. The first
 * time of all, what is already there is not. */
export function useUnseen(name: string, facts: string[] | undefined): string[] {
  const key = keyOf(name);
  const [before, setBefore] = useState(() => kept<string[]>(key));
  if (!before && facts) setBefore(facts);
  useSeenBy(key, facts);
  return (before && facts?.filter((fact) => !before.includes(fact))) ?? [];
}
