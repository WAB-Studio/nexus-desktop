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

/** In the person's order (RF-07), the same for every list of apps. */
export const listModules = () => invoke<ModuleInfo[]>("list_modules");
/** `order`: the enabled apps; each one turned off keeps its slot. */
export const setModuleOrder = (order: string[]) => invoke<void>("set_module_order", { order });
export const resetModuleOrder = () => invoke<void>("reset_module_order");

export const onModulesChanged = (handler: (modules: ModuleInfo[]) => void) =>
  listen<ModuleInfo[]>("modules-changed", (event) => handler(event.payload));
