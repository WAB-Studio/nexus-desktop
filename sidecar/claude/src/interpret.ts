import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";

import { findClaude } from "./claude-path.js";
import { userPrompt } from "./prompt.js";
import type { Failure, Reply, Request } from "./protocol.js";
import { options, prepare, run, withImage } from "./session.js";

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
  try {
    for await (const message of await run(withImage(userPrompt(request), request.image), settings)) {
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(String(error));
  } finally {
    prepare(settings);
  }

  return (structuredOutput(result) as { reply: Reply }).reply;
}

/** The structured output of a finished run, or why there is none. */
export function structuredOutput(result: SDKResultMessage | undefined): unknown {
  if (!result) throw unavailable("Claude Code ended without a result");
  if (result.subtype === "success" && result.structured_output) return result.structured_output;
  if (result.subtype === "success" || result.subtype === "error_max_structured_output_retries") {
    throw failed(`no structured reply (${result.subtype})`);
  }
  // Login, network and API failures all mean "try again later": the bar keeps the phrase for the person to retry.
  throw unavailable(`${result.subtype}: ${result.errors.join("; ")}`);
}
