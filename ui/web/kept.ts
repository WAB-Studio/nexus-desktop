import type { KeptStore } from "../common/kept";

/** Whose this tab is. */
const TAB = "nexus.person";

/** What the views last showed and what is being written, in this browser and for its person alone, signed out too. */
export function keptOf(person: string): KeptStore {
  const store = `kept.${person}/`;
  const mine = () => Object.keys(localStorage).filter((key) => key.startsWith(store));
  return {
    async read() {
      // A tab that slept while another person signed in still has the first one's.
      if (sessionStorage.getItem(TAB) !== person) sessionStorage.clear();
      sessionStorage.setItem(TAB, person);
      return Object.fromEntries(mine().map((key) => [key.slice(store.length), JSON.parse(localStorage.getItem(key)!)]));
    },
    write: async (key, value) => localStorage.setItem(store + key, JSON.stringify(value)),
    forget: () => mine().forEach((key) => localStorage.removeItem(key)),
  };
}
