// The page loads itself again when it is older than what it talks to: a screen's file that is no longer there, or a server
// with another contract. Once a minute at most: until the new one is deployed it would be the same.
const KEY = "nexus.reloaded";
const AGAIN_MS = 60_000;

export function loadNewVersion() {
  if (Date.now() - Number(sessionStorage.getItem(KEY)) < AGAIN_MS) return;
  sessionStorage.setItem(KEY, String(Date.now()));
  location.reload();
}
