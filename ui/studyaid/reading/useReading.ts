import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReadingView } from "studyaid-client/reading";
import { useKept } from "../../common/kept";
import { api, keys } from "../data/client";

export const useReading = () => useQuery({ queryKey: keys.reading, queryFn: api.reading });

/** Every change answers with the reading as it is now. Its error shows beside what was pressed. */
export function useReadingWrite() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (write: () => Promise<ReadingView>) => write(),
    onSuccess: (view) => {
      queries.setQueryData(keys.reading, view);
      // «Chapter read» checks the book's habit.
      void queries.invalidateQueries({ queryKey: keys.habits });
    },
    meta: { inlineError: true },
  });
}

/** What is being written `where` (a track, a track's book), kept until something is written elsewhere. */
export function useDraft<T>(key: string, where: string) {
  const [kept, keep] = useKept<{ where: string; value: T } | null>(`studyaid.reading.${key}`);
  const draft = kept?.where === where ? kept.value : null;
  return [draft, (value: T | null) => keep(value === null ? null : { where, value })] as const;
}
