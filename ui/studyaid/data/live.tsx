// What the platform tells the module, also while its view is hidden: whether the server is there, and its news. News refreshes the queries it makes stale and lets screens react (useNewsListener).
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppNotification } from "studyaid-client/api";
import { platform, type Link } from "../platform";
import { sendLeft } from "../voice/recording";
import { useComingNews } from "../voice/voices";
import { api, keys } from "./client";
import { useRunningFlows } from "./flows";
import { follow } from "./follow";

const KEEP = 50;
/** How often what shows is asked again while the server answers and its news do not come. */
const WITHOUT_NEWS_MS = 15_000;
/** Only for now: these change something on screen and are not listed. */
const TRANSIENT = new Set(["generation_updated", "error_logged", "language_changed"]);

type Listener = (news: AppNotification) => void;

interface News {
  /** Newest first. */
  items: AppNotification[];
  subscribe: (listener: Listener) => () => void;
}

/** `reached`: the server answered at least once since the view opened. */
type Connection = Link & { reached: boolean };

const LinkContext = createContext<Connection>({ state: "down", reached: false });
const NewsContext = createContext<News>({ items: [], subscribe: () => () => {} });

export const useLink = () => useContext(LinkContext);
export const useNews = () => useContext(NewsContext);

/** Calls `listener` for every new notification while the component shows. */
export function useNewsListener(listener: Listener) {
  const { subscribe } = useNews();
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => subscribe((news) => latest.current(news)), [subscribe]);
}

/** Newest first, without duplicates (ids come from the same server process). */
const merge = (a: AppNotification[], b: AppNotification[]) =>
  [...new Map([...a, ...b].map((news) => [news.id, news])).values()].sort((x, y) => y.id - x.id).slice(0, KEEP);

function refresh(queries: QueryClient, news: AppNotification) {
  const stale = (...queryKeys: (readonly unknown[])[]) =>
    queryKeys.forEach((queryKey) => void queries.invalidateQueries({ queryKey }));
  if (news.type === "language_changed") return stale(keys.status);
  if (news.type === "generation_updated") {
    if (news.generation) queries.setQueryData(keys.generation, news.generation);
    return;
  }
  if (news.exerciseId) {
    stale(keys.transcript(news.exerciseId));
    void queries.invalidateQueries({ queryKey: keys.exercise(news.exerciseId), exact: true });
  }
  if (news.type === "exercise_generated") stale(keys.exerciseLists);
  // A proposal, or one applied by itself: the syllabus (and the designer's state under it) and the weekly plan.
  if (news.type === "syllabus_proposal") stale(keys.curriculum, keys.weekly);
  if (news.type === "manual_written") stale(keys.curriculum);
  if (news.type === "art_drawn") stale(keys.myCommunity);
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const queries = useQueryClient();
  const [link, setLink] = useState<Connection>({ state: "down", reached: false });
  const [items, setItems] = useState<AppNotification[]>([]);
  const listeners = useRef(new Set<Listener>());
  useComingNews();
  // Known while hidden too: the news go on bringing them.
  useRunningFlows();

  useEffect(() => {
    let heard = false;
    let reached = false;
    return follow(platform.server.link, platform.server.onLink, (next) => {
      const up = next.state === "up";
      const first = !reached;
      reached ||= up;
      const back = up && next.news !== false && !heard;
      heard = up && next.news !== false;
      setLink({ ...next, reached });
      if (up) void sendLeft();
      if (!back) return;
      // The server may have started again, and its ids with it: the old items go.
      setItems([]);
      api.recentNotifications().then(
        (recent) => setItems((live) => merge(recent, live)),
        () => {},
      );
      // What was sent while the news did not come never arrived: everything is asked again.
      if (first) [keys.generation, keys.flows].forEach((queryKey) => void queries.invalidateQueries({ queryKey }));
      else void queries.invalidateQueries();
    });
  }, [queries]);

  const without = link.state === "up" && link.news === false;
  useEffect(() => {
    if (!without) return;
    const timer = setInterval(() => void queries.invalidateQueries(), WITHOUT_NEWS_MS);
    return () => clearInterval(timer);
  }, [queries, without]);

  useEffect(() => {
    const listening = platform.server.onNews((news) => {
      if (news.event === "ping") return;
      if (news.event === "flows_changed") return void queries.setQueryData(keys.flows, news.data.flows);
      if (news.event === "limit_changed" || news.event === "computer_changed") return void queries.invalidateQueries({ queryKey: keys.status });
      // Its box takes it (useMicrophone.ts).
      if (news.event === "recording_heard") return;
      if (news.event === "card_translated" || news.event === "cards_added") return void queries.invalidateQueries({ queryKey: keys.cardsDue });
      const { data } = news;
      if (!TRANSIENT.has(data.type)) setItems((items) => merge(items, [data]));
      refresh(queries, data);
      listeners.current.forEach((listener) => listener(data));
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, [queries]);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => void listeners.current.delete(listener);
  }, []);
  const news = useMemo(() => ({ items, subscribe }), [items, subscribe]);

  return (
    <LinkContext value={link}>
      <NewsContext value={news}>{children}</NewsContext>
    </LinkContext>
  );
}
