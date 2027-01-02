import type { KeptStore } from "../common/kept";

const PREFIX = "kept.";
const mine = () => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX));

/** What the views last showed, in this browser. */
export const keptHere: KeptStore = {
  read: async () => Object.fromEntries(mine().map((key) => [key.slice(PREFIX.length), JSON.parse(localStorage.getItem(key)!)])),
  write: async (key, value) => localStorage.setItem(PREFIX + key, JSON.stringify(value)),
  forget: () => mine().forEach((key) => localStorage.removeItem(key)),
};
