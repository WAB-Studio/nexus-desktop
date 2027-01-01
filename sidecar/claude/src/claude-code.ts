// The PC's Claude Code itself (RF-40): its version, the models it offers, and its update.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { type ModelInfo, query } from "@anthropic-ai/claude-agent-sdk";

import { claudeVersion, findClaude } from "./claude-path.js";
import { InterpretError, unavailable } from "./interpret.js";
import type { ClaudeCode, ClaudeCodeRequest } from "./protocol.js";
import { classify } from "./reason.js";
import { stopping } from "./session.js";

/** Reads it, after updating it if asked to. */
export async function claudeCode({ claudeCode }: ClaudeCodeRequest): Promise<ClaudeCode> {
  const claude = findClaude();
  if (!claude) throw unavailable("not_installed");
  if (claudeCode === "update") await update(claude);
  const [version, models] = await Promise.all([claudeVersion(claude), offered(claude)]);
  return {
    // "2.1.345 (Claude Code)"
    version: version.split(" ")[0]!,
    models: models.map(({ value, resolvedModel }) => ({ value, id: resolvedModel ?? value })),
  };
}

async function update(claude: string) {
  try {
    await promisify(execFile)(claude, ["update"], { windowsHide: true, signal: stopping.signal });
  } catch (error) {
    throw new InterpretError({ kind: "failed", code: classify(error, "update_failed") });
  }
}

/** Claude Code lists its models as it starts: nothing is asked, so nothing is spent. None if it doesn't. */
async function offered(claude: string): Promise<ModelInfo[]> {
  const run = query({
    prompt: (async function* () {
      await new Promise(() => {});
    })(),
    options: {
      pathToClaudeCodeExecutable: claude,
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
      stderr: (data) => process.stderr.write(data),
      abortController: stopping,
    },
  });
  try {
    return await run.supportedModels();
  } catch {
    return [];
  } finally {
    run.close();
  }
}
