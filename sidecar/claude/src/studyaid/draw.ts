import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, type CallToolResult, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { AgentTask, LocalTool } from "studyaid-client/agent-task";
import { answerErrors, type LogoAnswer, LogoSchema } from "studyaid-client/logo";
import { z } from "zod";

import { headers, type Run } from "./core.js";

/** The preview of a section waits for its fonts and its diagrams. */
const DRAW_TIMEOUT_MS = 40_000;

const Save = z.object({ logos: z.array(LogoSchema) });
const Edit = z.object({ course: z.string(), which: z.enum(["logo", "logoDark"]), old_text: z.string(), new_text: z.string() });

const say = (text: string, isError = false): CallToolResult => ({ content: [{ type: "text", text }], ...(isError && { isError }) });

/** The tools that draw, served inside this process: the picture is the core's, and without one the agent goes on. */
export class Drawing {
  /** Each course's logos, as its agent left them. */
  private readonly saved = new Map<string, LogoAnswer>();

  constructor(
    private readonly task: AgentTask,
    private readonly run: Run,
  ) {}

  /** What was saved, when the task may save logos. */
  logos(): LogoAnswer[] | undefined {
    return this.task.localTools.some(({ name }) => name === "save_logos") ? [...this.saved.values()] : undefined;
  }

  /** The tools as the task declares them, word for word: `tool()` would write their schemas again from zod. */
  server(name: string): McpSdkServerConfigWithInstance {
    const instance = new McpServer({ name, version: "1" }, { capabilities: { tools: {} } });
    const tools = this.task.localTools.map((tool) => ({
      ...tool,
      inputSchema: { ...tool.inputSchema, type: "object" as const },
      _meta: { "anthropic/alwaysLoad": true },
    }));
    instance.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
    instance.server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
      const tool = tools.find((t) => t.name === params.name);
      return tool ? this.call(tool.name, params.arguments) : say(`There is no tool ${params.name}`, true);
    });
    return { type: "sdk", name, instance, timeout: this.task.toolTimeoutMs };
  }

  private async call(tool: LocalTool, input: unknown): Promise<CallToolResult> {
    if (tool === "preview_blocks") {
      const picture = await this.picture("blocks", input);
      return picture ? { content: [picture] } : say("The preview is not available now: answer without it.", true);
    }
    if (tool === "save_logos") {
      const { data, error } = Save.safeParse(input);
      if (!data) return say(z.prettifyError(error), true);
      for (const logo of data.logos) this.saved.set(logo.course, logo);
      return this.shown(data.logos);
    }
    const { data, error } = Edit.safeParse(input);
    if (!data) return say(z.prettifyError(error), true);
    const { course, which, old_text, new_text } = data;
    const logo = this.saved.get(course);
    if (!logo) return say(`No saved logo for ${course}: save it first.`, true);
    if (logo[which].split(old_text).length !== 2) return say(`old_text must appear exactly once in ${course}'s ${which}.`, true);
    const edited = { ...logo, [which]: logo[which].replace(old_text, () => new_text) };
    this.saved.set(course, edited);
    return this.shown([edited]);
  }

  /** The rules the logos break, so they are corrected at once, and their picture. */
  private async shown(logos: LogoAnswer[]): Promise<CallToolResult> {
    const broken = [...answerErrors(logos)].map(([course, errors]) => `${course}: ${errors.join("; ")}`);
    const picture = await this.picture("logos", { logos });
    const text = broken.length ? `Saved. Rejected if answered as they are:\n${broken.join("\n")}` : picture ? "Saved." : "Saved (no preview available).";
    return { content: [{ type: "text", text }, ...(picture ? [picture] : [])] };
  }

  private async picture(what: "blocks" | "logos", body: unknown) {
    try {
      const answer = await fetch(`${this.run.base}/draw/${what}`, {
        method: "POST",
        headers: { ...headers(this.run, this.task.id), "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(DRAW_TIMEOUT_MS),
      });
      if (!answer.ok || answer.headers.get("content-type") !== "image/png") return null;
      return { type: "image" as const, data: Buffer.from(await answer.arrayBuffer()).toString("base64"), mimeType: "image/png" };
    } catch {
      return null;
    }
  }
}
