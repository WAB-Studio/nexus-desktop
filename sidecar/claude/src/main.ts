// Nexus's Claude sidecar: reads requests from stdin and writes replies to stdout, one JSON per line
// (see protocol.ts). The Rust core starts it on demand and stops it when idle by closing stdin:
// once the pipe is closed and the last reply is written, the process exits.
import { createInterface } from "node:readline";

import { chat } from "./chat.js";
import { claudeCode } from "./claude-code.js";
import { copilot } from "./copilot.js";
import { extract } from "./extract.js";
import { InterpretError, cancel, interpret } from "./interpret.js";
import type { CancelRequest, ChatRequest, ClaudeCodeRequest, CopilotRequest, ExtractRequest, Request, Response } from "./protocol.js";
import { classify } from "./reason.js";
import { stop } from "./session.js";

const send = (response: Response) => process.stdout.write(`${JSON.stringify(response)}\n`);

const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  // Not a request: nobody waits for a reply without an id, and throwing here would end the process.
  let request: Request | ExtractRequest | CopilotRequest | ChatRequest | ClaudeCodeRequest | CancelRequest | undefined;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  if (typeof request !== "object" || request === null) return;
  // Esc in the bar: the phrase's own line answers with an error, which the core no longer waits for.
  if ("cancel" in request) return cancel(request.cancel);
  if (typeof request.id !== "number") return;
  const id = request.id;
  const piece = (text: string) => send({ id, chunk: text });
  try {
    if ("chat" in request) send({ id, output: await chat(request, piece) });
    else if ("copilot" in request) send({ id, output: await copilot(request, piece) });
    else if ("claudeCode" in request) send({ id, output: await claudeCode(request) });
    else if ("extract" in request) send({ id, output: await extract(request) });
    else send({ id, reply: await interpret(request, piece, (step) => send({ id, step })) });
  } catch (error) {
    const failure =
      error instanceof InterpretError
        ? error.failure
        : { kind: "failed" as const, code: classify(error, "internal_error") };
    send({ id, error: failure });
  }
});
// Without this the waiting Claude Code processes would keep us alive, or outlive us on Windows.
lines.on("close", stop);
