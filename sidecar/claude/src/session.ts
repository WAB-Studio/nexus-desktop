import {
  type McpServerConfig,
  type Options,
  type Query,
  query,
  type SDKUserMessage,
  startup,
  type WarmQuery,
} from "@anthropic-ai/claude-agent-sdk";

import { replySchema, systemPrompt } from "./prompt.js";
import type { Image, Request } from "./protocol.js";

// Starting Claude Code takes 1-3 s, so after each phrase one more process is started with the same
// options and waits for the next phrase (RNF-04). It is used only if the options did not change
// (modules turned on or off, a new MCP token…); otherwise it is discarded and the phrase starts cold.
let spare: { key: string; warm: Promise<WarmQuery> } | undefined;

/** Aborted once Nexus stops the sidecar: the SDK then kills every Claude Code process it started. */
export const stopping = new AbortController();

export function options(request: Request, claude: string): Options {
  const mcpServers: Record<string, McpServerConfig> = {};
  for (const server of request.mcpServers) {
    mcpServers[server.name] = {
      type: "http",
      url: server.url,
      headers: { Authorization: `Bearer ${server.token}` },
    };
  }
  // Nexus serves only the read-only tools and refuses any other call (RF-05), so each server is allowed whole.
  const readServers = Object.keys(mcpServers).map((name) => `mcp__${name}`);
  return {
    pathToClaudeCodeExecutable: claude,
    model: request.model,
    systemPrompt: systemPrompt(request),
    outputFormat: { type: "json_schema", schema: replySchema(request) },
    // An answer's text as it is written, so the bar shows its first words early (RF-05).
    includePartialMessages: true,
    // No built-in tools (files, shell, web) and none of the user's settings, hooks or MCP
    // servers: only the apps' read-only tools, and anything not listed is denied (RF-05).
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
    mcpServers,
    allowedTools: readServers,
    permissionMode: "dontAsk",
    persistSession: false,
    // The bar is waiting (RNF-04); the eval (T20) may revisit it together with the model.
    effort: "low",
    // Room for a few lookups in a question plus one structured-output retry.
    maxTurns: readServers.length ? 10 : 3,
    stderr: (data) => process.stderr.write(data),
    abortController: stopping,
  };
}

/**
 * RF-45: the SDK takes an image only inside a user message's content, so a phrase with one is sent as a stream of
 * that single message. The image stays in memory: never a file, never logged (RNF-11).
 */
export function withImage(text: string, image: Image | null | undefined): string | AsyncIterable<SDKUserMessage> {
  if (!image) return text;
  const source = { type: "base64" as const, media_type: image.mediaType, data: image.data };
  const attached =
    image.mediaType === "application/pdf"
      ? { type: "document" as const, source: { ...source, media_type: "application/pdf" as const } }
      : { type: "image" as const, source: { ...source, media_type: image.mediaType } };
  const message: SDKUserMessage = {
    type: "user",
    message: { role: "user", content: [attached, { type: "text", text }] },
    parent_tool_use_id: null,
  };
  return (async function* () {
    yield message;
  })();
}

export async function run(prompt: string | AsyncIterable<SDKUserMessage>, options: Options): Promise<Query> {
  const reuse =
    spare?.key === JSON.stringify(options) ? await spare.warm.catch(() => undefined) : undefined;
  if (reuse) spare = undefined;
  else close();
  return reuse ? reuse.query(prompt) : query({ prompt, options });
}

/** Called once the phrase is answered, so the spare doesn't compete with it for the CPU. */
export function prepare(options: Options) {
  close();
  // A phrase cut short by the stop must not start a spare nobody would close.
  if (stopping.signal.aborted) return;
  const warm = startup({ options });
  // A spare that failed to start (no session yet…) is retried cold on the next phrase.
  warm.catch(() => undefined);
  spare = { key: JSON.stringify(options), warm };
}

/** A spare with these options, unless one is already waiting. */
export function warm(options: Options) {
  if (spare?.key !== JSON.stringify(options)) prepare(options);
}

/** Nexus closed stdin: end the phrases in flight and the spare. */
export function stop() {
  stopping.abort();
  close();
}

function close() {
  spare?.warm.then(
    (warm) => warm.close(),
    () => undefined,
  );
  spare = undefined;
}
