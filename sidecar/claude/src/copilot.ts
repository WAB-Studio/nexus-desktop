import type { Options } from "@anthropic-ai/claude-agent-sdk";

import { findClaude } from "./claude-path.js";
import { unavailable } from "./interpret.js";
import type { CopilotRequest } from "./protocol.js";
import { prepare, run, warm } from "./session.js";

// The meeting copilot (RF-44) runs in its own sidecar process, so the spare in `session.ts` is its own: the options
// never change between questions, so every question after `warm` starts on a Claude Code that is already up.
const SYSTEM = `You help the user during a live meeting. You get its live transcript, one line per turn:
"[mm:ss] Speaker: text", where "Me" is the user and "Others" is anyone else, then one instruction.
Write plain text only, no preamble and no Markdown, in the meeting's language. Keep it to 1-3 short sentences.
Use only what the transcript says; if it doesn't say, say so in a few words.`;

function options(model: string, claude: string): Options {
  return {
    pathToClaudeCodeExecutable: claude,
    model,
    systemPrompt: SYSTEM,
    // Text deltas as they come: the first words show before the answer is done.
    includePartialMessages: true,
    // Claude only reads the transcript: no tools, servers or user settings.
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
    mcpServers: {},
    permissionMode: "dontAsk",
    persistSession: false,
    effort: "low",
    maxTurns: 1,
    stderr: (data) => process.stderr.write(data),
  };
}

/** Streams the answer to `chunk` and returns it whole; `warm` only starts Claude Code. */
export async function copilot(request: CopilotRequest, chunk: (text: string) => void): Promise<string> {
  const claude = findClaude();
  if (!claude) throw unavailable("Claude Code is not installed");
  const settings = options(request.model, claude);
  if (request.copilot.kind === "warm") {
    warm(settings);
    return "";
  }
  let answer: string | undefined;
  try {
    for await (const message of await run(request.copilot.prompt, settings)) {
      if (
        message.type === "stream_event" &&
        message.event.type === "content_block_delta" &&
        message.event.delta.type === "text_delta"
      )
        chunk(message.event.delta.text);
      if (message.type === "result") {
        if (message.subtype !== "success") throw new Error(`${message.subtype}: ${message.errors.join("; ")}`);
        answer = message.result;
      }
    }
  } catch (error) {
    throw unavailable(String(error));
  } finally {
    prepare(settings);
  }
  if (answer === undefined) throw unavailable("Claude Code ended without a result");
  return answer;
}
