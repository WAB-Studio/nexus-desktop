import { useQuery } from "@tanstack/react-query";
import { api, keys } from "../data/client";

/** Today's cards, those of every track. */
export const useCardsDue = () => useQuery({ queryKey: keys.cardsDue, queryFn: api.dueCards });
