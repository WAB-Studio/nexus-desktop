import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MyCommunity } from "studyaid-client/community";
import { api, keys } from "../data/client";

export const useMyCommunity = () => useQuery({ queryKey: keys.myCommunity, queryFn: api.community });

/** A change of what is theirs, which answers all of it anew. `inline`: its error is said beside what was pressed. */
export function useMyChange<V = void>(change: (what: V) => Promise<MyCommunity>, { inline = false, onDone }: { inline?: boolean; onDone?: (mine: MyCommunity, what: V) => void } = {}) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (mine, what) => {
      queries.setQueryData(keys.myCommunity, mine);
      // They are among the people too.
      void queries.invalidateQueries({ queryKey: keys.people });
      onDone?.(mine, what);
    },
    meta: { inlineError: inline },
  });
}

/** Whom they block goes from every list; whom they unblock comes back. */
export function useBlock(onDone?: () => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({ handle, blocked }: { handle: string; blocked: boolean }) => api.setBlocked(handle, blocked),
    onSuccess: () => {
      onDone?.();
      return queries.invalidateQueries({ queryKey: keys.community });
    },
  });
}
