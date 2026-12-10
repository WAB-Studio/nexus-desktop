// The apps' read-only MCP tools for the eval, answered from `fixtures.json` so the ids a payload needs are always
// the same. Answers and input schemas follow the real apps (`tool-schemas.json` is a snapshot of their read tools;
// the answers mirror `src-tauri/src/testing/fixtures.json`). Just enough of MCP's streamable HTTP for Claude Code:
// JSON responses, no sessions, no SSE stream.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const loose = { type: "object", additionalProperties: true };
const schemas = JSON.parse(readFileSync(new URL("tool-schemas.json", import.meta.url)));

const fold = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const SAVED = "2026-12-09T15:00:00.000Z";
const row = ({ id, title, folder, body }) => ({ id, title, folder, tags: [], savedAt: SAVED, size: body.length, lead: body.slice(0, 120) });
// A refusal as the apps answer it: `isError` with `{ "error" }` as the only text.
const refusal = (error) => ({ $error: error });

function nodexCall({ notes }, tool, args) {
  const find = () => {
    const wanted = fold(args.note ?? "");
    return notes.find((n) => wanted && (fold(n.title).includes(wanted) || wanted.includes(fold(n.title)) || wanted === n.id));
  };
  switch (tool) {
    case "read_index": {
      const listed = notes.filter((n) => !args.folder || n.folder.startsWith(args.folder));
      return { today: "2026-12-10", total: listed.length, notes: listed.map(row) };
    }
    case "read_note": {
      const note = find();
      if (!note) return refusal("No hay una nota así.");
      return { ...row(note), version: 1, savedFrom: "web", body: note.body, offset: 0, truncated: false, nextOffset: null, linksOut: [], linksIn: [], secrets: [] };
    }
    case "list_backlinks": {
      const note = find();
      return note ? { title: note.title, backlinks: [] } : refusal("No hay una nota así.");
    }
    case "search_notes": {
      const words = fold(args.query ?? "").split(/\W+/).filter((w) => w.length > 2);
      const found = notes.filter((n) => words.some((w) => fold(`${n.title} ${n.body}`).includes(w)));
      return { notes: found.map((n) => ({ ...row(n), snippet: n.body.slice(0, 200), snippetMarked: null, snippetAt: 0 })) };
    }
    default:
      return refusal("No such tool in the fake");
  }
}

function wordbookCall({ words }, tool, args) {
  if (tool === "get_word") {
    const word = words.find((w) => fold(w.word) === fold(args.word ?? ""));
    if (!word) return { word: args.word, found: false, searches: [], phrases: [] };
    const { translation, definition, lastAt: at, phrases } = word;
    return { word: word.word, found: true, searches: [{ text: word.word, outcome: "unlisted", translation, definition, at }], phrases };
  }
  const query = fold(args.query ?? "");
  const listed = words.filter((w) => !query || fold(`${w.word} ${w.translation}`).includes(query));
  return { words: listed.map(({ phrases, ...w }) => w) };
}

/** Serves `/<module>/mcp` for each module in `readTools`; resolves to its base URL. */
export function startFakeApps(fixtures, readTools) {
  const call = (module, tool, args) => {
    if (module === "nodex") return nodexCall(fixtures.nodex, tool, args);
    if (module === "wordbook") return wordbookCall(fixtures.wordbook, tool, args);
    return fixtures[module]?.[tool] ?? refusal("No such tool in the fake");
  };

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
          tools: readTools[module].map((name) => ({
            name,
            inputSchema: schemas[module]?.[name]?.inputSchema ?? loose,
            annotations: { readOnlyHint: true },
          })),
        });
      case "tools/call": {
        const { name, arguments: args = {} } = message.params;
        const answer = call(module, name, args);
        if (answer?.$error) {
          return reply({ content: [{ type: "text", text: JSON.stringify({ error: answer.$error }) }], isError: true });
        }
        return reply({ content: [{ type: "text", text: JSON.stringify(answer) }] });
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
