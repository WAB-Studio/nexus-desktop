import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";

import { AnswerStream } from "./answer-stream.js";
import { findClaude } from "./claude-path.js";
import { userPrompt } from "./prompt.js";
import type { Failure, Reply, Request } from "./protocol.js";
import { options, prepare, run } from "./session.js";

export class InterpretError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
  }
}

export const unavailable = (message: string) =>
  new InterpretError({ kind: "unavailable", message });
const failed = (message: string) => new InterpretError({ kind: "failed", message });

/** The phrases being answered, by request id, so Esc in the bar can stop one (`cancel`). */
const running = new Map<number, { close(): void }>();

export function cancel(id: number) {
  running.get(id)?.close();
}

/** `piece`: each new bit of an answer's text, as Claude writes it. */
export async function interpret(request: Request, piece: (text: string) => void): Promise<Reply> {
  const claude = findClaude();
  if (!claude) throw unavailable("Claude Code is not installed");
  const settings = options(request, claude);
  const stream = new AnswerStream(piece);

  let result;
  try {
    const query = await run(userPrompt(request), settings);
    running.set(request.id, query);
    for await (const message of query) {
      stream.see(message);
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(String(error));
  } finally {
    running.delete(request.id);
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
