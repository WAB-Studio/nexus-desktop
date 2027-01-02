// The browser's Back, and Android's, over addresses that live in memory: each screen opened is an entry of the browser's
// history with the page's same address, and both move together.
import type { StudyRouter } from "../studyaid/routes";

interface Entry {
  /** Of this loading of the page: what an earlier one left is not in its router. */
  run: string;
  at: number;
}

export function followBrowser(router: StudyRouter) {
  const run = crypto.randomUUID();
  /** The router's entries, by their key, and where it is. */
  const keys = [router.state.location.key];
  let at = 0;
  const entry = (at: number): Entry => ({ run, at });
  const now = () => history.state as Entry | null;
  history.replaceState(entry(0), "");

  router.subscribe(({ location: { key }, historyAction }) => {
    if (key === keys[at]) return;
    if (historyAction === "REPLACE") keys[at] = key;
    else if (historyAction === "PUSH") {
      keys.splice(++at, Infinity, key);
      history.pushState(entry(at), "");
    } else {
      // Moved from inside (Alt+←), the browser follows; when it was the browser, it is there already.
      at = keys.indexOf(key);
      if (now()?.run === run && now()!.at !== at) history.go(at - now()!.at);
    }
  });
  window.addEventListener("popstate", () => {
    const to = now();
    if (to?.run !== run) void router.navigate("/", { replace: true });
    else if (to.at !== at) void router.navigate(to.at - at);
  });
}
