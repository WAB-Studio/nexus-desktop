import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

import { findClaude } from "../claude-path.js";
import type { Run } from "./core.js";

const run = promisify(execFile);

/** The first Claude Code that takes its MCP servers over stdin, as the Agent SDK gives them (`mcpServersDelivery`). */
const OLDEST = [2, 1, 326];

let asked: { file: string; version: Promise<string> } | undefined;

/** The PC's Claude Code, or why it cannot run a task. */
export async function usableClaude(): Promise<{ path: string } | { code: "not_installed" | "claude_outdated"; message: string }> {
  const path = findClaude();
  if (!path) return { code: "not_installed", message: "Claude Code is not installed" };
  // Asked again when it is updated while Nexus runs.
  const file = `${path} ${(await stat(path)).mtimeMs}`;
  if (asked?.file !== file)
    asked = { file, version: run(path, ["--version"], { windowsHide: true, timeout: 10_000 }).then((r) => r.stdout, () => "") };
  const version = (await asked.version).trim();
  return isOutdated(version) ? { code: "claude_outdated", message: `Claude Code ${version}` } : { path };
}

/** One that does not say its version is tried: its own error tells more. */
export function isOutdated(version: string): boolean {
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  const at = parts?.findIndex((part, i) => part !== OLDEST[i]) ?? -1;
  return at >= 0 && parts![at]! < OLDEST[at]!;
}

/** Claude Code's environment: with an API key in it, it would bill the key instead of the student's plan. */
export function environment({ apiKey }: Run): NodeJS.ProcessEnv {
  const { ANTHROPIC_API_KEY, ...env } = process.env;
  return { ...env, ...(apiKey && { ANTHROPIC_API_KEY }) };
}

/** Who is signed in to Claude Code; empty when it does not say. */
export async function signedIn(path: string, env: NodeJS.ProcessEnv): Promise<{ email?: string; orgId?: string }> {
  try {
    return JSON.parse((await run(path, ["auth", "status"], { env, windowsHide: true, timeout: 10_000 })).stdout);
  } catch {
    return {};
  }
}
