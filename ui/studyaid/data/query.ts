import { MutationCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { keys } from "./client";

declare module "@tanstack/react-query" {
  interface Register {
    /** `inlineError`: the screen shows this action's error next to it (a form, a dialog), so no toast. */
    mutationMeta: { inlineError?: boolean };
  }
}

/** What the server answered, for as long as the window lives. */
export const queryClient = new QueryClient({
  // A failed action shows its error as a toast, wherever the student is looking. Loading errors stay on their screen:
  // without the data there is nothing else to show there.
  mutationCache: new MutationCache({
    onError: (error, _vars, _result, _context, mutation) => {
      if (!mutation.meta?.inlineError) toast.error(error.message);
    },
  }),
  defaultOptions: {
    // Data only changes through this view or the news. The platform does the asking: whether the browser thinks there
    // is a network says nothing.
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false, networkMode: "always" },
    mutations: { networkMode: "always" },
  },
});

/** An exercise began or ended: the lists go at once, since until the server answers they would still have it where it was. */
export const forgetLists = (queries: QueryClient) => queries.resetQueries({ queryKey: keys.exerciseLists });
