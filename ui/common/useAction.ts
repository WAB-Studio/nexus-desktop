import { useCallback, useRef, useState } from "react";

/**
 * One way for a button to call the core: `pending` while it runs, a second `run` while pending is ignored, and the
 * error it threw (cleared on the next run). `run` resolves to the result, or `undefined` if it failed or was ignored.
 */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);
  const latest = useRef(fn);
  latest.current = fn;
  const run = useCallback(async (...args: A): Promise<R | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      return await latest.current(...args);
    } catch (thrown) {
      setError(thrown);
      return undefined;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);
  return { run, pending, error };
}
