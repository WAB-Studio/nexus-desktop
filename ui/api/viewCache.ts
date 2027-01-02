// The main window's kept reads in the core's encrypted store. Mirrors `commands/view_cache.rs`.
import type { KeptStore } from "../common/kept";
import { invoke } from "./invoke";

export const viewCache: KeptStore = {
  read: () => invoke<Record<string, unknown>>("view_cache"),
  write: (key, value) => invoke<void>("keep_view", { key, value }),
};
