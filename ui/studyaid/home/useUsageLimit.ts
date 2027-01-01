import { useEffect, useState } from "react";
import { onUsageLimit, usageLimit } from "../../api/studyaid";
import { follow } from "../data/follow";
import { useNow } from "../lib/useNow";

/** Until when the student's Claude plan is at its limit; null once it is not. */
export function useUsageLimit() {
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => follow(usageLimit, onUsageLimit, setUntil), []);
  return useNow(Boolean(until), 15_000) < (until ?? 0) ? until : null;
}
