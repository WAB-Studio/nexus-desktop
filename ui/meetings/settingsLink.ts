// Meetings' settings live in the Meetings view, behind its gear, as Meeting Transcriber's. A link from anywhere (the
// key banner, a notification, Settings) opens them there on one page.
import { goInStudyAid, navigate } from "../window/navigate";

/** The view id a notification or the core sends for a page: `meetings-settings` or `meetings-settings-<page>`. */
const PREFIX = "meetings-settings";

type Listener = (page: string | null) => void;
const listeners = new Set<Listener>();
// Asked for before the Meetings view was on screen: it opens there once mounted.
let pending: string | null | undefined;

/** Opens Meetings ⚙, on `page` when given. */
export function openMeetingsSettings(page?: string) {
  pending = page ?? null;
  listeners.forEach((listener) => listener(pending ?? null));
  navigate("meetings");
}

/** The settings page asked for while the view was elsewhere, once; `undefined` when none was. */
export function takeMeetingsSettings(): string | null | undefined {
  const asked = pending;
  pending = undefined;
  return asked;
}

/** The Meetings view follows each link; returns the unsubscribe. */
export function onMeetingsSettings(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A view id from the core: `meetings-settings[-page]` opens Meetings ⚙ and becomes `meetings`; `studyaid/<address>` opens
 * studyAid there. */
export function routed(view: string | null): string | null {
  if (view?.startsWith("studyaid/")) {
    goInStudyAid(view.slice("studyaid".length));
    return "studyaid";
  }
  if (view === null || !view.startsWith(PREFIX)) return view;
  pending = view.slice(PREFIX.length + 1) || null;
  listeners.forEach((listener) => listener(pending ?? null));
  return "meetings";
}
