import type { Options, SDKUserMessage, SessionStore } from "@anthropic-ai/claude-agent-sdk";
import type { AgentMessage, AgentTask } from "studyaid-client/agent-task";

import { environment } from "./claude.js";
import { headers, type Run } from "./core.js";
import type { Drawing } from "./draw.js";
import type { Skills } from "./plugins.js";
import { type Refusal, WebGate } from "./web-gate.js";

/** The server's tools, as Claude Code names their MCP server. */
export const SERVER = "studyaid";
const DRAWING = "drawing";
/** How long the server's tools may take to connect: Claude Code's own default is 30 s. */
const CONNECT_MS = 10_000;

export interface Parts {
  claude: string;
  skills: Skills | null;
  store: SessionStore | null;
  drawing: Drawing;
  abortController: AbortController;
}

export function options(task: AgentTask, run: Run, { claude, skills, store, drawing, abortController }: Parts): Options {
  const { session, limits } = task;
  return {
    pathToClaudeCodeExecutable: claude,
    model: task.model,
    effort: task.effort,
    systemPrompt: task.systemPrompt,
    cwd: run.cwd,
    // Nothing of the student's own Claude Code: no settings, hooks, memory or connectors.
    settingSources: [],
    strictMcpConfig: true,
    tools: [...task.builtins, ...(skills ? ["Skill"] : [])],
    // `tools` is not enough: Claude Code adds to the prompt any file or folder of the PC that the message names with an `@`.
    // This refuses it in every form it takes: from a drive, the folder, the home or another PC, quoted or not.
    disallowedTools: ["Read(//**)"],
    plugins: skills?.plugins.map((path) => ({ type: "local", path })) ?? [],
    skills: skills?.names ?? [],
    mcpServers: {
      ...(task.serverTools.length && {
        [SERVER]: { type: "http", url: `${run.base}/mcp`, headers: headers(run, task.id), alwaysLoad: true, timeout: task.toolTimeoutMs },
      }),
      ...(task.localTools.length && { [DRAWING]: drawing.server(DRAWING) }),
    },
    permissionMode: "dontAsk",
    hooks: hooks(task),
    ...(task.outputSchema && { outputFormat: { type: "json_schema", schema: task.outputSchema } }),
    ...(session.kind === "none" && { persistSession: false }),
    ...(session.kind === "resume" && { resume: session.id, forkSession: session.fork }),
    ...(store && { sessionStore: store }),
    includePartialMessages: true,
    maxTurns: limits.maxTurns,
    maxBudgetUsd: limits.maxBudgetUsd,
    stderr: (data) => process.stderr.write(data),
    abortController,
    env: {
      ...environment(run),
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_AGENT_SDK_CLIENT_APP: "studyaid/0.1",
      CLAUDE_CODE_PROMPT_CACHE_TTL: task.cacheTtl,
      MCP_TIMEOUT: String(CONNECT_MS),
    },
  };
}

/** Only what the task declares may be called. `dontAsk` refuses what no hook allows, and this refuses what it would let by. */
function hooks(task: AgentTask): Options["hooks"] {
  const gate = new WebGate(task.message.text);
  const allowed = new Set([
    // The structured answer arrives through this tool: without it there is none.
    ...(task.outputSchema ? ["StructuredOutput"] : []),
    ...(task.skills.length ? ["Skill"] : []),
    ...task.builtins,
    ...task.serverTools.map((name) => `mcp__${SERVER}__${name}`),
    ...task.localTools.map(({ name }) => `mcp__${DRAWING}__${name}`),
  ]);
  const refusal = (tool: string, input: unknown): Refusal => {
    if (!allowed.has(tool)) return `The ${tool} tool is not available`;
    return tool === "WebFetch" ? gate.check((input as { url?: unknown } | null)?.url) : null;
  };
  return {
    PreToolUse: [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name !== "PreToolUse") return {};
            const reason = refusal(input.tool_name, input.tool_input);
            return {
              hookSpecificOutput: {
                hookEventName: "PreToolUse",
                permissionDecision: reason === null ? "allow" : "deny",
                ...(reason !== null && { permissionDecisionReason: reason }),
              },
            };
          },
        ],
      },
    ],
    PostToolUse: [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name === "PostToolUse") gate.observe(input.tool_name, input.tool_response);
            return {};
          },
        ],
      },
    ],
  };
}

/** The message as the SDK takes one with files: the documents, the images, then the text. */
export function userMessage({ text, images = [], documents = [] }: AgentMessage): SDKUserMessage {
  const files = [
    ...documents.map((doc) => ({
      type: "document" as const,
      title: doc.name,
      source: { type: "base64" as const, media_type: doc.mediaType, data: doc.base64 },
    })),
    ...images.map((image) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: image.mediaType, data: image.base64 },
    })),
  ];
  return {
    type: "user",
    parent_tool_use_id: null,
    message: { role: "user", content: files.length ? [...files, { type: "text", text }] : text },
  };
}
