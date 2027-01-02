// studyAid's news, from a page: one connection, which also says whether the server is there. It tries again by itself, later
// each time, and at once when the page is back on screen or on the network, where a phone cut it without a word. As the
// core's (`modules/studyaid/news.rs`).
import type { NewsEvent } from "studyaid-client/news";
import type { Failure, Link, Server } from "../studyaid/platform";

const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
/** The server says something every 15 s: a page that comes back after hearing nothing for longer connects anew. */
const STALE_MS = 20_000;
/** Only the person can change these: no use trying by itself. */
const SETTLED = ["sign_in_required", "not_allowed", "not_joined"];

export function webNews(server: {
  listen: (signal: AbortSignal, onHeard: () => void) => AsyncIterable<NewsEvent>;
  /** Anything it answers, to learn whether it is there when its news are not. */
  ask: () => Promise<unknown>;
}): Pick<Server, "link" | "reconnect" | "onLink" | "onNews"> {
  let link: Link = { state: "down" };
  let connection = new AbortController();
  let heardAt = 0;
  let started = false;
  /** Ends the wait between two tries, or keeps the next one from waiting. */
  let hurried = false;
  let wake = () => {};
  const retry = () => {
    hurried = true;
    wake();
  };
  const links = new Set<(link: Link) => void>();
  const listeners = new Set<(news: NewsEvent) => void>();
  /** Who waits to know how a try went. */
  let waiting: (() => void)[] = [];

  const say = (next: Link) => {
    const changed = next.state !== link.state || next.news !== link.news || next.code !== link.code;
    link = next;
    waiting.splice(0).forEach((done) => done());
    if (changed) links.forEach((tell) => tell(link));
  };

  /** Until it is cut; answers why. */
  async function listen(): Promise<Failure> {
    connection = new AbortController();
    try {
      const news = server.listen(connection.signal, () => {
        heardAt = Date.now();
        say({ state: "up" });
      });
      for await (const event of news) listeners.forEach((tell) => tell(event));
      // The server never ends them but to stop.
      return { code: "restarting" };
    } catch (error) {
      return error as Failure;
    }
  }

  async function run() {
    let delay = FIRST_RETRY_MS;
    for (;;) {
      const from = Date.now();
      const ended = await listen();
      if (connection.signal.aborted) {
        // What was said meanwhile is asked for once they come again.
        if (link.state === "up") say({ state: "up", news: false });
        continue;
      }
      if (heardAt > from + delay) delay = FIRST_RETRY_MS;
      const down = await server.ask().then(
        () => null,
        // It said goodbye: it is not that the network is down.
        (error: Failure) => (ended.code === "restarting" && !SETTLED.includes(error.code) ? ended : error),
      );
      say(down ? { state: "down", code: down.code } : { state: "up", news: false });
      if (!hurried)
        await new Promise<void>((resolve) => {
          wake = resolve;
          if (!SETTLED.includes(down?.code ?? "")) setTimeout(resolve, delay);
        });
      hurried = false;
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    }
  }

  const back = () => {
    if (document.visibilityState !== "visible" || Date.now() - heardAt < STALE_MS) return;
    connection.abort();
    retry();
  };
  const begin = () => {
    if (started) return;
    started = true;
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    void run();
  };

  return {
    async link() {
      begin();
      return link;
    },
    async reconnect() {
      begin();
      if (link.state === "up" && link.news !== false) return link;
      const tried = new Promise<void>((resolve) => waiting.push(resolve));
      retry();
      await tried;
      return link;
    },
    async onLink(handler) {
      links.add(handler);
      return () => void links.delete(handler);
    },
    async onNews(handler) {
      listeners.add(handler);
      return () => void listeners.delete(handler);
    },
  };
}
