import type { SDKPartialAssistantMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentTask } from "studyaid-client/agent-task";

import type { TaskEvent } from "./lines.js";

/** A long tool input (a proposal of several courses) takes minutes: report its size every so many characters. */
const PROGRESS_CHARS = 2000;
/** Inputs longer than this are not parsed for a detail (a proposal): only their size is shown. */
const DETAIL_MAX_CHARS = 4000;

const clip = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** A few words on what a tool is working on, from its input: the search, the page, the file. */
function detailOf(tool: string, json: string): string | undefined {
  if (json.length > DETAIL_MAX_CHARS) return undefined;
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(json || "{}") as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const str = (key: string) => (typeof input[key] === "string" && input[key].trim()) || undefined;
  const quoted = (text: string | undefined) => text && `“${text}”`;
  switch (tool.toLowerCase()) {
    case "websearch":
      return quoted(str("query") && clip(str("query")!));
    case "webfetch": {
      const url = str("url");
      return url && URL.canParse(url) ? new URL(url).host.replace(/^www\./, "") : url && clip(url, 40);
    }
    case "read":
    case "write":
    case "edit":
      return str("file_path")?.split(/[\\/]/).filter(Boolean).at(-1);
    case "grep":
      return quoted(str("pattern") && clip(str("pattern")!, 40));
    case "glob":
      return str("pattern") && clip(str("pattern")!, 40);
    case "skill":
      return str("skill");
    default:
      return undefined;
  }
}

/** The turn as it is written: its text blocks, and what the student may see of it meanwhile (`show`). */
export class Turn {
  /** Every text block, not only the last one (the SDK's `result`): text before a tool call is part of the reply. */
  readonly blocks: string[] = [];
  /** Each tool or thinking block is a step; an update of the current one (its size, its detail) repeats its number. */
  private step = 0;
  private tool: { name: string; json: string; reported: number } | null = null;

  constructor(
    private readonly show: AgentTask["show"],
    private readonly emit: (event: TaskEvent) => void,
  ) {}

  see({ event, parent_tool_use_id }: SDKPartialAssistantMessage) {
    if (parent_tool_use_id !== null) return;
    if (event.type === "content_block_start") this.start(event.content_block);
    else if (event.type === "content_block_delta" && event.delta.type === "text_delta") this.text(event.delta.text);
    else if (event.type === "content_block_delta" && event.delta.type === "input_json_delta") this.input(event.delta.partial_json);
    else if (event.type === "content_block_stop") this.stop();
  }

  private start(block: { type: string; name?: unknown }) {
    this.tool = null;
    if (block.type === "tool_use" || block.type === "server_tool_use") {
      this.tool = { name: String(block.name).split("__").at(-1)!, json: "", reported: 0 };
      this.step += 1;
      this.activity();
    } else if (block.type === "thinking") {
      this.step += 1;
      this.activity();
    } else if (block.type === "text") {
      if (this.blocks.some(Boolean)) this.delta("\n\n");
      this.blocks.push("");
    }
  }

  private text(text: string) {
    this.blocks.push((this.blocks.pop() ?? "") + text);
    this.delta(text);
  }

  private input(json: string) {
    if (!this.tool) return;
    this.tool.json += json;
    if (this.tool.json.length - this.tool.reported < PROGRESS_CHARS) return;
    this.tool.reported = this.tool.json.length;
    this.activity({ chars: this.tool.json.length });
  }

  private stop() {
    const detail = this.tool && detailOf(this.tool.name, this.tool.json);
    if (detail) this.activity({ detail });
    this.tool = null;
  }

  private delta(text: string) {
    if (this.show === "text") this.emit({ event: "delta", data: { text } });
  }

  private activity(more: { detail?: string; chars?: number } = {}) {
    if (this.show !== "none") this.emit({ event: "activity", data: { step: this.step, tool: this.tool?.name ?? null, ...more } });
  }
}
