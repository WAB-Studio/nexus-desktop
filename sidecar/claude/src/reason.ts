// Stable failure codes for Nexus's log. The raw error text can echo the person's phrase, so it never leaves
// the sidecar (RNF-11); Rust also drops any code that isn't a plain snake_case word.

const MARKERS: [string, string[]][] = [
  ["not_logged_in", ["not logged in", "/login", "invalid api key", "oauth token", "authentication"]],
  ["rate_limited", ["rate limit", "usage limit", "overloaded"]],
  ["timeout", ["timeout", "timed out", "etimedout"]],
  ["network", ["econnrefused", "econnreset", "enotfound", "eai_again", "fetch failed", "socket hang up", "network"]],
];

/** The code of the first known marker in `text`, or `fallback`. */
export function classify(text: unknown, fallback: string): string {
  const lower = String(text).toLowerCase();
  return MARKERS.find(([, markers]) => markers.some((m) => lower.includes(m)))?.[0] ?? fallback;
}
