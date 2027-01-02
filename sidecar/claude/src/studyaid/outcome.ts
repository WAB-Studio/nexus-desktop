import { type SDKMessage, type SDKResultMessage, USAGE_LIMIT_ERROR_PREFIXES } from "@anthropic-ai/claude-agent-sdk";
import type { AgentLimit, FailCode, TaskResult } from "studyaid-client/agent-task";

import { classify } from "../reason.js";

export type Outcome = TaskResult["outcome"];

export const failed = (code: FailCode, message: string): Outcome => ({ kind: "failed", code, message });

const isLimitText = (text: string) => USAGE_LIMIT_ERROR_PREFIXES.some((prefix) => text.trimStart().startsWith(prefix));

/** The SDK's results for a call its options stopped, by the limit each one is. */
const LIMITS: Partial<Record<string, AgentLimit>> = { error_max_turns: "turns", error_max_budget_usd: "budget" };

/** The windows of the plan that are one model's own: at their limit, the others go on. */
const OF_A_MODEL = ["seven_day_opus", "seven_day_sonnet"];

/** An error's text as one of the codes the student can do something about. */
export function failCode(text: string): FailCode {
  const code = classify(text, "sdk_error");
  if (code === "not_logged_in") return code;
  return code === "network" || code === "timeout" ? "network" : "sdk_error";
}

/** What the SDK's messages say of a call: how it ended and what it spent. */
export class Account {
  sessionId: string | null = null;
  usage: TaskResult["usage"] = null;
  durationMs: number | null = null;
  contextTokens: number | null = null;
  compacted = false;
  /** The skills Claude Code loaded. */
  skills: string[] = [];
  /** The limit the plan reached. */
  private limit: { whole: boolean; resetsAt: string | null } = { whole: true, resetsAt: null };
  private signedOut = false;

  /** `blocks`: the reply as it was streamed. Returns how the call ended, when this message says it. */
  see(m: SDKMessage, blocks: readonly string[]): Outcome | null {
    if (m.type === "system" && m.subtype === "init") {
      this.sessionId = m.session_id;
      this.skills = m.skills;
    } else if (m.type === "system" && m.subtype === "compact_boundary") this.compacted = true;
    else if (m.type === "rate_limit_event" && m.rate_limit_info.status === "rejected") {
      const { resetsAt, rateLimitType } = m.rate_limit_info;
      this.limit = { whole: !OF_A_MODEL.includes(rateLimitType ?? ""), resetsAt: resetsAt ? new Date(resetsAt * 1000).toISOString() : null };
    } else if (m.type === "assistant") return this.reply(m);
    else if (m.type === "result") return this.result(m, blocks);
    return null;
  }

  /** An API error comes as an assistant message: its text is the SDK's, never the agent's. */
  private reply(m: Extract<SDKMessage, { type: "assistant" }>): Outcome | null {
    if (!m.error) {
      const u = m.message.usage;
      if (m.parent_tool_use_id === null)
        this.contextTokens = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      return null;
    }
    this.signedOut ||= m.error === "authentication_failed" || m.error === "oauth_org_not_allowed";
    const text = m.message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
    return m.error === "rate_limit" || isLimitText(text) ? this.usageLimit(text) : null;
  }

  private result(m: SDKResultMessage, blocks: readonly string[]): Outcome {
    const u = m.usage;
    this.durationMs = m.duration_ms;
    this.usage = {
      inputTokens: u.input_tokens,
      outputTokens: u.output_tokens,
      cacheReadTokens: u.cache_read_input_tokens,
      cacheCreationTokens: u.cache_creation_input_tokens,
      turns: m.num_turns,
      totalCostUsd: m.total_cost_usd,
    };
    if (m.subtype !== "success") {
      const limit = LIMITS[m.subtype];
      if (limit) return { kind: "agent_limit", limit };
      const text = [m.subtype, ...m.errors].join("; ");
      return failed(this.signedOut ? "not_logged_in" : failCode(text), text);
    }
    // A success with is_error carries the API's error text, not the answer.
    if (m.is_error) return isLimitText(m.result) ? this.usageLimit(m.result) : failed(this.signedOut ? "not_logged_in" : failCode(m.result), m.result);
    const said = blocks.filter((block) => block.trim());
    return { kind: "done", blocks: said.length ? said : m.result ? [m.result] : [], output: m.structured_output };
  }

  private usageLimit(text: string): Outcome {
    return { kind: "usage_limit", ...this.limit, text };
  }
}
