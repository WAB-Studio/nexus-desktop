import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import type { Step } from "./protocol.js";

/** The stderr prefix the Rust core logs as it is (`adapters/claude/stderr.rs`); every other stderr line is only counted. */
export const LOG_PREFIX = "nexus-log: ";

/**
 * What Claude Code was given and did in one run, for Nexus's log: the servers with their status, the MCP tools it
 * sees, each tool it calls and how the run ended. Only names Nexus chose: never the phrase, an answer or a tool's
 * input or output (RNF-11).
 */
export function logRun(message: SDKMessage) {
  if (message.type === "system" && message.subtype === "init") {
    const servers = message.mcp_servers.map((s) => `${s.name} ${s.status}`).join(", ");
    const tools = message.tools.filter((t) => t.startsWith("mcp__"));
    write(`servers [${servers}]; ${tools.length} MCP tools [${tools.join(", ")}]`);
  } else if (message.type === "assistant") {
    for (const block of message.message.content) {
      if (block.type === "tool_use") write(`calls ${block.name}`);
    }
  } else if (message.type === "result") {
    write(`run ended: ${message.subtype}, ${message.num_turns} turns, ${message.duration_ms} ms`);
  }
}

/** RF-74: the tools an assistant message calls, for the bar to show what Claude is doing. */
export function stepsOf(message: SDKMessage): Step[] {
  if (message.type !== "assistant") return [];
  return message.message.content.flatMap((block) => {
    if (block.type !== "tool_use") return [];
    const input = block.input as { name?: unknown } | null;
    const target = block.name === "mcp__pc__open" && typeof input?.name === "string" ? input.name : undefined;
    return [target ? { tool: block.name, target } : { tool: block.name }];
  });
}

export function write(line: string) {
  process.stderr.write(`${LOG_PREFIX}${line}\n`);
}
