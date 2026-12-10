// Nexus's Claude sidecar: reads requests from stdin and writes replies to stdout, one JSON per line
// (see protocol.ts). The Rust core starts it on demand and stops it when idle by closing stdin:
// once the pipe is closed and the last reply is written, the process exits.
import { createInterface } from "node:readline";

import { copilot } from "./copilot.js";
import { extract } from "./extract.js";
import { InterpretError, interpret } from "./interpret.js";
import type { CopilotRequest, ExtractRequest, Request, Response } from "./protocol.js";
import { close } from "./session.js";

const send = (response: Response) => process.stdout.write(`${JSON.stringify(response)}\n`);

const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  const request = JSON.parse(line) as Request | ExtractRequest | CopilotRequest;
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
        : { kind: "failed" as const, message: String(error) };
    send({ id: request.id, error: failure });
  }
});
// Without this the waiting Claude Code process would keep us alive.
lines.on("close", close);
