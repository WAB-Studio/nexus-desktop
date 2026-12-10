import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";

import { findClaude } from "./claude-path.js";
import { userPrompt } from "./prompt.js";
import type { Failure, Reply, Request } from "./protocol.js";
import { options, prepare, run } from "./session.js";

export class InterpretError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
  }
}

export const unavailable = (message: string) =>
  new InterpretError({ kind: "unavailable", message });
const failed = (message: string) => new InterpretError({ kind: "failed", message });

export async function interpret(request: Request): Promise<Reply> {
  const claude = findClaude();
  if (!claude) throw unavailable("Claude Code is not installed");
  const settings = options(request, claude);

  let result;
  const down = new AppsDown();
  try {
    for await (const message of await run(userPrompt(request), settings)) {
      down.watch(message);
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(String(error));
  } finally {
    prepare(settings);
  }

  const { reply } = structuredOutput(result) as { reply: Reply };
  // RF-39: an app's read tools didn't respond, so the ids a command needs couldn't be read; whatever Claude
  // said instead, the phrase waits in the queue and is interpreted again once the app is back.
  if (reply.kind !== "command" && down.names.size)
    throw unavailable(`${[...down.names].join(", ")} did not respond`);
  return reply;
}

/** The MCP servers (apps) that failed to connect or whose tools failed during a run. */
class AppsDown {
  readonly names = new Set<string>();
  // A tool call's id → its server, to name the server of a failed result.
  private calls = new Map<string, string>();

  watch(message: unknown) {
    const m = message as {
      type: string;
      subtype?: string;
      mcp_servers?: { name: string; status: string }[];
      message?: { content?: unknown };
    };
    if (m.type === "system" && m.subtype === "init")
      for (const server of m.mcp_servers ?? []) if (server.status === "failed") this.names.add(server.name);
    const content = m.message?.content;
    const blocks = Array.isArray(content) ? (content as Record<string, unknown>[]) : [];
    for (const block of blocks) {
      if (block.type === "tool_use" && typeof block.name === "string" && block.name.startsWith("mcp__"))
        this.calls.set(String(block.id), block.name.split("__")[1]);
      const server = this.calls.get(String(block.tool_use_id));
      if (block.type === "tool_result" && block.is_error === true && server) this.names.add(server);
    }
  }
}

/** The structured output of a finished run, or why there is none. */
export function structuredOutput(result: SDKResultMessage | undefined): unknown {
  if (!result) throw unavailable("Claude Code ended without a result");
  if (result.subtype === "success" && result.structured_output) return result.structured_output;
  if (result.subtype === "success" || result.subtype === "error_max_structured_output_retries") {
    throw failed(`no structured reply (${result.subtype})`);
  }
  // Login, network and API failures all mean "try again later": the phrase waits in the queue.
  throw unavailable(`${result.subtype}: ${result.errors.join("; ")}`);
}
