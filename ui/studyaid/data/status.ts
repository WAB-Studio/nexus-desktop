import { useQuery } from "@tanstack/react-query";
import { api, keys } from "./client";

/** Read when the view opens and after a reconnection, which asks for everything again. */
export const useStatus = () => useQuery({ queryKey: keys.status, queryFn: api.status });
