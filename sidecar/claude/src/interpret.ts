import type { SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";

import { AnswerStream } from "./answer-stream.js";
import { findClaude } from "./claude-path.js";
import { userPrompt } from "./prompt.js";
import type { Failure, Reply, Request, Step } from "./protocol.js";
import { classify } from "./reason.js";
import { logRun, stepsOf } from "./run-log.js";
import { options, prepare, run, withImage } from "./session.js";

export class InterpretError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.code);
  }
}

export const unavailable = (code: string) => new InterpretError({ kind: "unavailable", code });
const failed = (code: string) => new InterpretError({ kind: "failed", code });

/** The phrases being answered, by request id, so Esc in the bar can stop one (`cancel`). */
const running = new Map<number, { close(): void }>();

export function cancel(id: number) {
  running.get(id)?.close();
}

/** `piece`: each new bit of an answer's text, as Claude writes it; `step`: each tool it calls (RF-74). */
export async function interpret(
  request: Request,
  piece: (text: string) => void,
  step: (called: Step) => void = () => undefined,
): Promise<Reply> {
  const claude = findClaude();
  if (!claude) throw unavailable("not_installed");
  const settings = options(request, claude);
  const stream = new AnswerStream(piece);

  let result;
  try {
    const query = await run(withImage(userPrompt(request), request.image), settings);
    running.set(request.id, query);
    for await (const message of query) {
      logRun(message);
      stepsOf(message).forEach(step);
      stream.see(message);
      if (message.type === "result") result = message;
    }
  } catch (error) {
    throw unavailable(classify(error, "sdk_error"));
  } finally {
    running.delete(request.id);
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
