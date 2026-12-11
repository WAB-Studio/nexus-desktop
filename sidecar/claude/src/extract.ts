import { query } from "@anthropic-ai/claude-agent-sdk";

import { findClaude } from "./claude-path.js";
import { structuredOutput, unavailable } from "./interpret.js";
import type { ExtractRequest } from "./protocol.js";
import { classify } from "./reason.js";
import { stopping } from "./session.js";

/**
 * Background work for meetings (RF-29, RF-32): one text in, one JSON answer matching the schema
 * out. No tools, no MCP servers and none of the user's settings: Claude only reads the text.
 */
export async function extract(request: ExtractRequest): Promise<unknown> {
  const claude = findClaude();
  if (!claude) throw unavailable("not_installed");
  let result;
  try {
    const run = query({
      prompt: request.extract.text,
      options: {
        pathToClaudeCodeExecutable: claude,
        model: request.model,
        effort: request.effort,
        systemPrompt: request.extract.instructions,
        outputFormat: { type: "json_schema", schema: request.extract.schema },
        tools: [],
        settingSources: [],
        strictMcpConfig: true,
        mcpServers: {},
        permissionMode: "dontAsk",
        persistSession: false,
        // One structured-output retry.
        maxTurns: 3,
        stderr: (data) => process.stderr.write(data),
        abortController: stopping,
      },
    });
    for await (const message of run) {
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(classify(error, "sdk_error"));
  }
  return structuredOutput(result);
}
