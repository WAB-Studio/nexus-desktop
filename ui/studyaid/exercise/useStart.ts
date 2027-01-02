import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { api, keys } from "../data/client";
import { forgetLists } from "../data/query";

/** The exercises started from this window, so that nothing starts one twice. */
const started = new Set<string>();

export type Start = ReturnType<typeof useStart>;

/** Opening a pending exercise starts it: the server decides its order and records it. `failed`: why it did not. */
export function useStart(id: string, pending: boolean) {
  const queries = useQueryClient();
  const [error, setError] = useState<Error | null>(null);
  const start = useCallback(async () => {
    started.add(id);
    try {
      await api.start(id);
      setError(null);
    } catch (error) {
      // Coming back to it tries again.
      started.delete(id);
      setError(error as Error);
    }
    await Promise.all([forgetLists(queries), queries.invalidateQueries({ queryKey: keys.exercise(id), exact: true })]);
  }, [id, queries]);
  useEffect(() => {
    if (pending && !started.has(id)) void start();
  }, [pending, id, start]);
  return { failed: pending ? error : null, start };
}
