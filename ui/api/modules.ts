// Tauri commands and events for the modules area; the UI reaches the core only through `ui/api/`. Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// `local`: an app on this PC (studyAid), shown like a website once Nexus has started it.
export type ModuleView = { kind: "web"; url: string } | { kind: "local" } | { kind: "native" };

export interface ModuleInfo {
  id: string;
  enabled: boolean;
  view: ModuleView;
}

export const listModules = () => invoke<ModuleInfo[]>("list_modules");

export const onModulesChanged = (handler: (modules: ModuleInfo[]) => void) =>
  listen<ModuleInfo[]>("modules-changed", (event) => handler(event.payload));
