// The apps' read-only MCP tools for the eval, answered from `fixtures.json` so the ids a payload needs are always
// the same. Just enough of MCP's streamable HTTP for Claude Code: JSON responses, no sessions, no SSE stream.
import { createServer } from "node:http";

const loose = { type: "object", additionalProperties: true };
const schemas = {
  read_note: {
    type: "object",
    properties: { note: { type: "string", description: "Title or id of the note" } },
    required: ["note"],
  },
  search_notes: {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
  },
};

const fold = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

function nodexCall(nodex, tool, args) {
  const notes = nodex.notes;
  switch (tool) {
    case "read_index":
      return { folders: nodex.folders, notes: notes.map(({ id, title, folder }) => ({ id, title, folder })) };
    case "read_note": {
      const wanted = fold(Object.values(args).join(" "));
      const note = notes.find((n) => wanted.includes(fold(n.title)) || wanted.includes(n.id));
      return note ?? { error: "note not found" };
    }
    case "search_notes": {
      const words = fold(Object.values(args).join(" ")).split(/\W+/).filter((w) => w.length > 2);
      return notes
        .filter((n) => words.some((w) => fold(`${n.title} ${n.body}`).includes(w)))
        .map(({ id, title, folder, body }) => ({ id, title, folder, excerpt: body.slice(0, 200) }));
    }
    default:
      return [];
  }
}

/** Serves `/<module>/mcp` for each module in `readTools`; resolves to its base URL. */
export function startFakeApps(fixtures, readTools) {
  const call = (module, tool, args) =>
    module === "nodex" ? nodexCall(fixtures.nodex, tool, args) : (fixtures[module]?.[tool] ?? []);

  const handle = (module, message) => {
    const reply = (result) => ({ jsonrpc: "2.0", id: message.id, result });
    switch (message.method) {
      case "initialize":
        return reply({
          protocolVersion: message.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: `fake-${module}`, version: "0" },
        });
      case "tools/list":
        return reply({
          tools: readTools[module].map((name) => ({ name, inputSchema: schemas[name] ?? loose })),
        });
      case "tools/call": {
        const { name, arguments: args = {} } = message.params;
        const text = JSON.stringify(call(module, name, args));
        return reply({ content: [{ type: "text", text }] });
      }
      default:
        return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "method not found" } };
    }
  };

  const server = createServer((req, res) => {
    const module = req.url.split("/")[1];
    if (req.method !== "POST" || !readTools[module]) {
      res.writeHead(405).end();
      return;
    }
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const parsed = JSON.parse(body);
      const replies = [parsed]
        .flat()
        .filter((m) => m.id !== undefined)
        .map((m) => handle(module, m));
      if (!replies.length) {
        res.writeHead(202).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(Array.isArray(parsed) ? replies : replies[0]));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      resolve({ base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() });
    }),
  );
}
