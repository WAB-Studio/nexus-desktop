// Lets a view open another sidebar entry: a link to Settings or to a module's view.
import { remember } from "./reloadState";

type Listener = (id: string) => void;

const listeners = new Set<Listener>();

export const navigate = (id: string) => listeners.forEach((listener) => listener(id));

/** The window follows it; returns the unsubscribe. */
export function onNavigate(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Where studyAid's view is, and starts (`studyaid/routes.tsx`). */
export const STUDYAID_PLACE = "studyaid.place";
const places = new Set<Listener>();

/** From outside it, an address of its own (`/roadmap`): it goes there if it is open, or else starts there. */
export function goInStudyAid(address: string) {
  remember(STUDYAID_PLACE, address);
  places.forEach((listener) => listener(address));
}

export const onStudyAidPlace = (listener: Listener) => void places.add(listener);
