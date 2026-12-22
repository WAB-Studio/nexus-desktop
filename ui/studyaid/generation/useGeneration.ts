// The queue that writes the exercises, as the server tells it: the news keep it fresh (data/live.tsx).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentWorkItem } from "studyaid-client/agent-work";
import type { GenerationSnapshot } from "studyaid-client/api";
import type { FlowInfo } from "../../api/studyaid";
import { api, keys } from "../data/client";
import { useRunningFlows } from "../data/live";

export const useGeneration = () => useQuery({ queryKey: keys.generation, queryFn: api.generation });

/** Asks for an exercise of a track, or of any in focus. Whoever asks shows its error: a 409 says there is one already. */
export function useGenerate() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: api.generate,
    meta: { inlineError: true },
    onSettled: () => queries.invalidateQueries({ queryKey: keys.generation }),
  });
}

/** The jobs on their way: those being written or, with none, the next one that waits. */
export const underWay = (queue: GenerationSnapshot | undefined) =>
  queue ? (queue.running.length ? queue.running : queue.queued.slice(0, 1)) : [];

const isGeneration = ({ flow, args }: FlowInfo) => flow === "agent-work" && (args as AgentWorkItem).kind === "generation";

/** Whether this Nexus is the one writing. The server says «running» for a while after the one that wrote is gone. */
export const useWritingHere = () => useRunningFlows().some(isGeneration);
