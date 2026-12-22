import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { AgentWorkItem } from "studyaid-client/agent-work";
import type { FlowInfo } from "../../api/studyaid";
import { api, keys } from "../data/client";
import { useRunningFlows } from "../data/live";
import { pendingOf } from "../lib/proposal";

const POLL_MS = 3000;

/** Its own turns, and the reviews it is asked for, which the core starts. */
const isDesigners = ({ flow, args }: FlowInfo) =>
  flow === "designer-turn" || flow === "designer-retry" || (flow === "agent-work" && (args as AgentWorkItem).kind === "designer");

/** What the course designer is doing: whether it works (here, or as the server says) and its proposals that wait, as one
 * id (null without any). While it works it is asked again and again, so its proposal shows even with its chat closed. */
export function useDesignerState() {
  const running = useRunningFlows().some(isDesigners);
  const query = useQuery({
    queryKey: keys.curriculumAgent,
    queryFn: api.curriculumAgent,
    refetchInterval: ({ state }) => (running || state.data?.busy ? POLL_MS : false),
  });
  // The last answer is from before it ended, or from before the view was hidden.
  const { refetch } = query;
  const ran = useRef(running);
  useEffect(() => {
    if (ran.current && !running) void refetch();
    ran.current = running;
  }, [running, refetch]);
  return { ...query, busy: running || Boolean(query.data?.busy), pending: pendingOf(query.data) };
}
