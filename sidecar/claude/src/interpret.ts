import { findClaude } from "./claude-path.js";
import { userPrompt } from "./prompt.js";
import type { Failure, Reply, Request } from "./protocol.js";
import { options, prepare, run } from "./session.js";

export class InterpretError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
  }
}

const unavailable = (message: string) => new InterpretError({ kind: "unavailable", message });
const failed = (message: string) => new InterpretError({ kind: "failed", message });

export async function interpret(request: Request): Promise<Reply> {
  const claude = findClaude();
  if (!claude) throw unavailable("Claude Code is not installed");
  const settings = options(request, claude);

  let result;
  try {
    for await (const message of await run(userPrompt(request), settings)) {
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(String(error));
  } finally {
    prepare(settings);
  }

  if (!result) throw unavailable("Claude Code ended without a result");
  if (result.subtype === "success" && result.structured_output) {
    return (result.structured_output as { reply: Reply }).reply;
  }
  if (result.subtype === "success" || result.subtype === "error_max_structured_output_retries") {
    throw failed(`no structured reply (${result.subtype})`);
  }
  // Login, network and API failures all mean "try again later": the phrase waits in the queue.
  throw unavailable(`${result.subtype}: ${result.errors.join("; ")}`);
}
