import { useEffect, useState } from "react";
import { keep, kept } from "../../common/kept";

/** Of `facts` (the ids of what happened), those this PC had not seen when the screen opened: each is news once. The first
 * time of all, what is already there is not. */
export function useUnseen(name: string, facts: string[] | undefined): string[] {
  const key = `studyaid.seen.${name}`;
  const [before, setBefore] = useState(() => kept<string[]>(key));
  if (!before && facts) setBefore(facts);
  useEffect(() => {
    const seen = kept<string[]>(key);
    if (facts && (!seen || facts.some((fact) => !seen.includes(fact)))) keep(key, [...new Set([...(seen ?? []), ...facts])]);
  }, [key, facts]);
  return (before && facts?.filter((fact) => !before.includes(fact))) ?? [];
}
