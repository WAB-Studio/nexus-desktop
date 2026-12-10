// RF-07: the sidebar cycles expanded → icons only → hidden (button, Ctrl+B), and the choice is kept.
export const SIDEBAR_MODES = ["expanded", "icons", "hidden"] as const;
export type SidebarMode = (typeof SIDEBAR_MODES)[number];

const STORAGE_KEY = "window.sidebar";

export const nextMode = (mode: SidebarMode): SidebarMode =>
  SIDEBAR_MODES[(SIDEBAR_MODES.indexOf(mode) + 1) % SIDEBAR_MODES.length];

// Storage can be unavailable or full; the sidebar then just isn't remembered.
export function savedMode(): SidebarMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return SIDEBAR_MODES.find((mode) => mode === stored) ?? "expanded";
  } catch {
    return "expanded";
  }
}

export function saveMode(mode: SidebarMode) {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Not remembered; it still changes now.
  }
}
