// RF-07: the sidebar toggles full ↔ a slim rail of icons (button, Ctrl+B), never hidden, and the choice is kept.
export type SidebarMode = "full" | "rail";

const STORAGE_KEY = "window.sidebar";

export const nextMode = (mode: SidebarMode): SidebarMode => (mode === "full" ? "rail" : "full");

// Storage can be unavailable or full; the sidebar then just isn't remembered. The older "icons" and "hidden"
// choices both collapsed it, so they become the rail.
export function savedMode(): SidebarMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "rail" || stored === "icons" || stored === "hidden" ? "rail" : "full";
  } catch {
    return "full";
  }
}

export function saveMode(mode: SidebarMode) {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Not remembered; it still changes now.
  }
}
