// What the student looks up while reading. The server records every lookup it answers as a fact, a repeated one too, so
// only a press asks: never a screen shown again, a reconnection or a second render. The answers stay while the window does.
import { hashKey, queryOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { FlowArgs, FlowValue } from "studyaid-client/flows";
import type { OtherSense, ReadingLookup, ReadingPlace } from "studyaid-client/reading";
import { flowValue, runningFlows, watchedValue } from "../../api/studyaid";
import { keys } from "../data/client";

/** The words, the sentence they are in and where it was read. The place is the one of the press: the student may go on to
 * the next chapter with the entry open. */
export interface Selected extends ReadingPlace {
  text: string;
  context: string;
  track: string;
}

const LOOKUPS = ["reading-lookup"];

/** One asked for before the window was closed goes on in the core. */
export async function answerOf<F extends "lookup" | "reading-lookup">(flow: F, args: FlowArgs<F>): Promise<FlowValue<F>> {
  const running = (await runningFlows()).find((other) => other.flow === flow && hashKey([other.args]) === hashKey([args]));
  return running ? watchedValue<F>(running.id) : flowValue(flow, args);
}

/** Only watched with it (`enabled: false`): `lookUp` does the asking. */
export const lookupQuery = (selected: Selected) =>
  queryOptions({
    queryKey: [...LOOKUPS, selected],
    queryFn: async ({ client }): Promise<ReadingLookup> => {
      const answer = await answerOf("reading-lookup", selected);
      void client.invalidateQueries({ queryKey: keys.reading });
      return answer;
    },
    staleTime: "static",
    gcTime: Infinity,
    retry: false,
  });

/** Asks for one; nothing when its answer is known or on its way. */
export const lookUp = (queries: QueryClient, selected: Selected) => queries.query(lookupQuery(selected)).catch(() => {});

/** Those that failed can be asked for again. */
export const forgetFailed = (queries: QueryClient) =>
  queries.resetQueries({ queryKey: LOOKUPS, predicate: ({ state }) => state.status === "error" });

/** Switches an entry to another of its senses, which is the sentence's from then on. */
export function useSense(selected: Selected) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (other: OtherSense): Promise<ReadingLookup> =>
      "sense" in other
        ? flowValue("reading-sense", { ...selected, sense: other.sense })
        : flowValue("reading-lookup", { ...selected, pick: other.gloss }),
    onSuccess: (answer) => {
      queries.setQueryData(lookupQuery(selected).queryKey, answer);
      void queries.invalidateQueries({ queryKey: keys.reading });
    },
    meta: { inlineError: true },
  });
}

/** A card keeps the sense of `saved` now: every answer with it says so. */
export const markSaved = (queries: QueryClient, track: string, saved: ReadingLookup) =>
  queries.setQueriesData<ReadingLookup>({ queryKey: [...LOOKUPS, { track }] }, (answer) =>
    answer && "sense" in answer && "sense" in saved && hashKey([answer.sense]) === hashKey([saved.sense])
      ? { ...answer, result: { ...answer.result, saved: true } }
      : answer,
  );
