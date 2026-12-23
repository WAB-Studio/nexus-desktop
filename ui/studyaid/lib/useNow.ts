import { useEffect, useState } from "react";

/** Date.now(), re-rendering every `ms` while `active` (from the clock, so a throttled background tab stays right). */
export function useNow(active: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // Back to the clock as soon as it is active again, not one tick later with the time it stopped at.
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
