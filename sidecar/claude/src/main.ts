// Nexus's Claude sidecar: reads requests from stdin and writes replies to stdout, one JSON per line
// (see protocol.ts). The Rust core starts it on demand and stops it when idle by closing stdin:
// once the pipe is closed and the last reply is written, the process exits.
import { createInterface } from "node:readline";

import { extract } from "./extract.js";
import { InterpretError, cancel, interpret } from "./interpret.js";
import type { CancelRequest, ExtractRequest, Request, Response } from "./protocol.js";
import { close } from "./session.js";

const send = (response: Response) => process.stdout.write(`${JSON.stringify(response)}\n`);

const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  const request = JSON.parse(line) as Request | ExtractRequest | CancelRequest;
  // Esc in the bar: the phrase's own line answers with an error, which the core no longer waits for.
  if ("cancel" in request) return cancel(request.cancel);
  try {
    if ("extract" in request) send({ id: request.id, output: await extract(request) });
    else {
      const piece = (text: string) => send({ id: request.id, chunk: text });
      send({ id: request.id, reply: await interpret(request, piece) });
    }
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
