import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/**
 * The reply is structured output, so an answer's text arrives as a JSON string inside it, a few characters at a
 * time. This follows that JSON as it is written and hands on the answer's new text (RF-05: first words in ~2 s).
 * A command's reply has no `"kind":"answer"`, so nothing of it is ever handed on.
 */
export class AnswerStream {
  private json = "";
  private sent = 0;

  /** `anyText`: a conversation's reply, whose `text` streams with no `"kind":"answer"` before it (RF-61). */
  constructor(
    private readonly piece: (text: string) => void,
    private readonly anyText = false,
  ) {}

  see(message: SDKMessage) {
    if (message.type !== "stream_event") return;
    const event = message.event;
    if (event.type === "content_block_start") {
      // A tool call to an app is not the reply; text before it ("let me look") isn't either.
      this.json = "";
    } else if (event.type === "content_block_delta") {
      const delta = event.delta;
      if (delta.type === "text_delta") this.json += delta.text;
      else if (delta.type === "input_json_delta") this.json += delta.partial_json;
      else return;
      const text = answerSoFar(this.json, this.anyText);
      if (text.length > this.sent) {
        this.piece(text.slice(this.sent));
        this.sent = text.length;
      }
    }
  }
}

/** The decoded `text` of an answer reply in partial JSON, as far as it is complete; "" for anything else. */
export function answerSoFar(json: string, anyText = false): string {
  const kind = /"kind"\s*:\s*"([a-z]*)"/.exec(json);
  if (!anyText && kind?.[1] !== "answer") return "";
  const start = /"text"\s*:\s*"/.exec(json);
  if (!start) return "";
  let text = "";
  for (let i = start.index + start[0].length; i < json.length; i++) {
    const c = json[i];
    if (c === '"') break;
    if (c !== "\\") {
      text += c;
      continue;
    }
    // An escape still being written waits for its next delta.
    const escape = json[i + 1] === "u" ? json.slice(i, i + 6) : json.slice(i, i + 2);
    if (escape.length < (json[i + 1] === "u" ? 6 : 2)) break;
    text += JSON.parse(`"${escape}"`);
    i += escape.length - 1;
  }
  return text;
}
