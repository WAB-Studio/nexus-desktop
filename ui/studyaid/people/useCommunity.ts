import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { MyCommunity } from "studyaid-client/community";
import { markSeen, seenOf } from "../capybara/useUnseen";
import { api, keys } from "../data/client";

/** What its lines are seen under. */
const SEEN = "community";
const NEWS_MS = 5 * 60_000;
const STUDYING_MS = 30_000;

export const useMyCommunity = () => useQuery({ queryKey: keys.myCommunity, queryFn: api.community });
const useIsIn = () => !!useMyCommunity().data?.in;

/** Everybody's lines, for who is in. `reading`, they are on screen: from then on this PC has seen them. */
export function useCommunityNews(reading = false) {
  const news = useQuery({ queryKey: keys.communityNews, queryFn: api.communityNews, enabled: useIsIn(), refetchInterval: NEWS_MS });
  const lines = news.data?.lines;
  useEffect(() => {
    if (reading && lines) markSeen(SEEN, lines.flatMap(({ ids }) => ids));
  }, [reading, lines]);
  return news;
}

/** The others who are at an exercise now. */
export const useStudying = () => useQuery({ queryKey: keys.studying, queryFn: api.studying, enabled: useIsIn(), refetchInterval: STUDYING_MS });

/** Whether somebody else has a line this PC has not shown yet. */
export function useUnseenLines(): boolean {
  const mine = useMyCommunity().data;
  const lines = useCommunityNews().data?.lines;
  const seen = seenOf(SEEN);
  return !!mine?.in && !!lines?.some(({ ids, handle }) => handle !== mine.profile?.handle && ids.some((id) => !seen?.includes(id)));
}

/** Who of the others masters a topic they do not master yet. */
export const useKnown = (topic: string) =>
  useQuery({ queryKey: keys.known, queryFn: api.known, enabled: useIsIn(), select: (known) => known.find((each) => each.topic === topic)?.people }).data;

/** A change of what is theirs, which answers all of it anew. `inline`: its error is said beside what was pressed. */
export function useMyChange<V = void>(change: (what: V) => Promise<MyCommunity>, { inline = false, onDone }: { inline?: boolean; onDone?: (mine: MyCommunity, what: V) => void } = {}) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (mine, what) => {
      // They are among the others too; out of it, nothing read of the others stays.
      const others = { queryKey: keys.community, predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => queryKey[1] !== keys.myCommunity[1] };
      if (mine.in) void queries.invalidateQueries(others);
      else queries.removeQueries(others);
      queries.setQueryData(keys.myCommunity, mine);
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
