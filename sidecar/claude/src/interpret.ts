import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";

import { findClaude } from "./claude-path.js";
import { userPrompt } from "./prompt.js";
import type { Failure, Reply, Request } from "./protocol.js";
import { classify } from "./reason.js";
import { options, prepare, run } from "./session.js";

export class InterpretError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.code);
  }
}

export const unavailable = (code: string) => new InterpretError({ kind: "unavailable", code });
const failed = (code: string) => new InterpretError({ kind: "failed", code });

export async function interpret(request: Request): Promise<Reply> {
  const claude = findClaude();
  if (!claude) throw unavailable("not_installed");
  const settings = options(request, claude);

  let result;
  try {
    for await (const message of await run(userPrompt(request), settings)) {
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(classify(error, "sdk_error"));
  } finally {
    prepare(settings);
  }

  return (structuredOutput(result) as { reply: Reply }).reply;
}

/** The structured output of a finished run, or why there is none. */
export function structuredOutput(result: SDKResultMessage | undefined): unknown {
  if (!result) throw unavailable("no_result");
  if (result.subtype === "success" && result.structured_output) return result.structured_output;
  if (result.subtype === "success" || result.subtype === "error_max_structured_output_retries") {
    throw failed(result.subtype === "success" ? "no_structured_reply" : result.subtype);
  }
  // Login, network and API failures all mean "try again later": the bar keeps the phrase for the person to retry.
  throw unavailable(classify(result.errors.join(" "), result.subtype));
}
