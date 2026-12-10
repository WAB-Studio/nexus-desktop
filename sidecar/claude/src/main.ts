// Nexus's Claude sidecar: reads requests from stdin and writes replies to stdout, one JSON per line
// (see protocol.ts). The Rust core starts it on demand and stops it when idle by closing stdin:
// once the pipe is closed and the last reply is written, the process exits.
import { createInterface } from "node:readline";

import { copilot } from "./copilot.js";
import { extract } from "./extract.js";
import { InterpretError, interpret } from "./interpret.js";
import type { CopilotRequest, ExtractRequest, Request, Response } from "./protocol.js";
import { classify } from "./reason.js";
import { stop } from "./session.js";

const send = (response: Response) => process.stdout.write(`${JSON.stringify(response)}\n`);

const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  // Not a request: nobody waits for a reply without an id, and throwing here would end the process.
  let request: Request | ExtractRequest | CopilotRequest | undefined;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  if (typeof request?.id !== "number") return;
  try {
    if ("copilot" in request) {
      const chunk = (text: string) => send({ id: request.id, chunk: text });
      send({ id: request.id, output: await copilot(request, chunk) });
    } else
      send(
        "extract" in request
          ? { id: request.id, output: await extract(request) }
          : { id: request.id, reply: await interpret(request) },
      );
  } catch (error) {
    const failure =
      error instanceof InterpretError
        ? error.failure
        : { kind: "failed" as const, code: classify(error, "internal_error") };
    send({ id: request.id, error: failure });
  }
});
// Without this the waiting Claude Code processes would keep us alive, or outlive us on Windows.
lines.on("close", stop);
