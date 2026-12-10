// F5 reloads the window's page: what was on screen comes back. sessionStorage lives as long as the window, so a
// window opened again starts fresh. Storage can be unavailable; the view then just isn't kept.

export function restored(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Not kept; it still shows now.
  }
}

/** The small windows (bar, meeting prompt) hold what is being typed or answered only in the page: no reload there. */
export function blockReload() {
  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();
    if (key === "f5" || ((event.ctrlKey || event.metaKey) && key === "r")) event.preventDefault();
  });
}
