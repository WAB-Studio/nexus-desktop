// Lets a view open another sidebar entry: a link to Settings or to a module's view.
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
