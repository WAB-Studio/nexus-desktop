// The main window's kept reads in the core's encrypted store. Mirrors `commands/view_cache.rs`.
import { invoke } from "@tauri-apps/api/core";

export const viewCache = () => invoke<Record<string, unknown>>("view_cache");
export const keepView = (key: string, value: unknown) => invoke<void>("keep_view", { key, value });
