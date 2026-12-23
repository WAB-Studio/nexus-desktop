import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { HabitsView } from "studyaid-client/habits";
import { api, keys } from "../data/client";

export const useHabits = () => useQuery({ queryKey: keys.habits, queryFn: api.habits });

/** Every change answers with the habits as they are now, which is what shows everywhere. */
export function useHabitWrite() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (write: () => Promise<HabitsView>) => write(),
    onSuccess: (view) => queries.setQueryData(keys.habits, view),
  });
}
