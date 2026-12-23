/** Why a tool may not be called; null when it may. */
export type Refusal = string | null;

/** The address WebFetch compares: without scheme (it upgrades http to https), fragment or a trailing slash. */
function urlKey(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.host}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return null;
  }
}

/** The http(s) addresses written in `text`, without the punctuation that ends a sentence. */
const urlsIn = (text: string) =>
  [...text.matchAll(/https?:\/\/[^\s<>"'`()[\]{}]+/g)].map((m) => m[0].replace(/[.,;:!?]+$/, ""));

/**
 * Where WebFetch may go in one task. An agent with WebFetch also reads the student's data, and a page it reads could
 * tell it to put that data in an address it then opens. So it opens only an address it was given: a result of one of
 * its WebSearches in this task, an address in the message it answers, or where one of those redirected (the site picks
 * that one, not the agent). It never builds one.
 */
export class WebGate {
  private readonly allowed = new Set<string>();

  constructor(message: string) {
    urlsIn(message).forEach((url) => this.add(url));
  }

  /** Each tool's result: WebSearch's results and WebFetch's redirects add addresses. */
  observe(tool: string, response: unknown) {
    const r = (response ?? {}) as { results?: unknown; code?: unknown; result?: unknown };
    if (tool === "WebSearch" && Array.isArray(r.results)) {
      for (const item of r.results) {
        const content = (item as { content?: unknown } | null)?.content;
        if (Array.isArray(content)) for (const hit of content) this.add((hit as { url?: unknown } | null)?.url);
      }
    }
    // A redirect to another host: WebFetch answers with it and the agent fetches it next.
    if (tool === "WebFetch" && typeof r.code === "number" && r.code >= 300 && r.code < 400 && typeof r.result === "string")
      urlsIn(r.result).forEach((url) => this.add(url));
  }

  check(url: unknown): Refusal {
    const key = typeof url === "string" ? urlKey(url) : null;
    if (key && this.allowed.has(key)) return null;
    return "WebFetch only opens an address from this call's WebSearch results (or the message), exactly as it appeared: search first";
  }

  private add(url: unknown) {
    const key = typeof url === "string" ? urlKey(url) : null;
    if (key) this.allowed.add(key);
  }
}
