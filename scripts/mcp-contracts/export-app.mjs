// Prints one shelf app's real `tools/list` as JSON (RNF-07). Run by `refresh.mjs` inside `<shelf>/apps/<app>`, with
// shelf's own tsx and dependencies, so the schemas are exactly what the app's MCP serves. No database is reached:
// listing tools runs no handler, and the route's sign-in is skipped by calling the handler itself.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

// `server-only` comes with Next.js and only refuses to load in a client bundle: here it is nothing.
const SERVER_ONLY = new URL("server-only.cjs", import.meta.url).href;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "server-only" ? { url: SERVER_ONLY, shortCircuit: true } : next(specifier, context),
});

const { buildHandler } = await import(pathToFileURL(`${process.cwd()}/lib/mcp/server.ts`).href);
const handler = buildHandler();

const MARK = "tools/list:";
let id = 0;
async function rpc(method, params, session) {
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (session) headers["mcp-session-id"] = session;
  const body = JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
  const response = await handler(new Request("http://localhost/mcp", { method: "POST", headers, body }));
  const text = await response.text();
  // A streamable HTTP answer is JSON or one SSE event.
  const data = text.trimStart().startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:"))?.slice(5);
  const message = JSON.parse(data ?? "null");
  if (!message || message.error) throw new Error(`${method}: ${response.status} ${text.slice(0, 500)}`);
  return { result: message.result, session: response.headers.get("mcp-session-id") ?? session };
}

const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "nexus-contracts", version: "1" },
});
const { result } = await rpc("tools/list", {}, init.session);
// On a line of its own, apart from anything an app module logs while loading.
// Exits once written: a pipe's write is asynchronous on Linux, and the app's modules may keep the process alive.
process.stdout.write(`\n${MARK}${JSON.stringify(result.tools)}\n`, () => process.exit(0));
