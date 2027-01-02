import { useQuery } from "@tanstack/react-query";
import { api, keys } from "../data/client";

/** With none left, the next ones come at an hour that nobody tells. */
const ASK_MS = 10 * 60_000;

/** Today's cards, those of every track. */
export const useCardsDue = () =>
  useQuery({ queryKey: keys.cardsDue, queryFn: api.dueCards, refetchInterval: ({ state }) => (state.data?.cards.length === 0 ? ASK_MS : false) });
