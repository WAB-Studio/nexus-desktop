import type { McpServerConfig, Options } from "@anthropic-ai/claude-agent-sdk";

import { AnswerStream } from "./answer-stream.js";
import { findClaude } from "./claude-path.js";
import { structuredOutput, unavailable } from "./interpret.js";
import type { ChatRequest } from "./protocol.js";
import { classify } from "./reason.js";
import { logRun } from "./run-log.js";
import { prepare, run, stopping } from "./session.js";

// A conversation (RF-61) runs in its own sidecar process. Its system prompt and schema stay the same for the whole
// conversation, so the spare in `session.ts` starts the next turn warm.
function options(request: ChatRequest, claude: string): Options {
  const mcpServers: Record<string, McpServerConfig> = {};
  for (const server of request.chat.mcpServers) {
    mcpServers[server.name] = { type: "http", url: server.url, headers: { Authorization: `Bearer ${server.token}` } };
  }
  return {
    pathToClaudeCodeExecutable: claude,
    model: request.model,
    systemPrompt: request.chat.system,
    outputFormat: { type: "json_schema", schema: request.chat.schema },
    includePartialMessages: true,
    // Only Nexus's read servers, which run read-only tools and refuse any other: Claude can look anything up
    // without asking and can't write. Nexus writes after the user's yes.
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
    mcpServers,
    allowedTools: Object.keys(mcpServers).map((name) => `mcp__${name}`),
    permissionMode: "dontAsk",
    persistSession: false,
    // Money decisions on a batch of deliveries: worth more thought than a bar phrase.
    effort: "medium",
    // Several lookups per delivery, plus one structured-output retry.
    maxTurns: 40,
    stderr: (data) => process.stderr.write(data),
    abortController: stopping,
  };
}

/** One turn: streams the reply's `text` to `piece` and returns the whole structured reply. */
export async function chat(request: ChatRequest, piece: (text: string) => void): Promise<unknown> {
  const claude = findClaude();
  if (!claude) throw unavailable("not_installed");
  const settings = options(request, claude);
  const stream = new AnswerStream(piece, true);
  let result;
  try {
    for await (const message of await run(request.chat.prompt, settings)) {
      logRun(message);
      stream.see(message);
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(classify(error, "sdk_error"));
  } finally {
    prepare(settings);
  }
  return structuredOutput(result);
}
