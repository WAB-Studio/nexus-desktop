import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";

import type { ClaudeOf } from "studyaid-client/work";
import { claudeVersion, findClaude } from "../claude-path.js";
import type { Run } from "./core.js";

const run = promisify(execFile);

/** The first Claude Code that takes its MCP servers over stdin, as the Agent SDK gives them (`mcpServersDelivery`). */
const OLDEST = [2, 1, 326];

/** The PC's Claude Code, or why it cannot run a task. */
export async function usableClaude(): Promise<{ path: string } | { code: "not_installed" | "claude_outdated"; message: string }> {
  const path = findClaude();
  if (!path) return { code: "not_installed", message: "Claude Code is not installed" };
  const version = await claudeVersion(path);
  return isOutdated(version) ? { code: "claude_outdated", message: `Claude Code ${version}` } : { path };
}

/** One that does not say its version is tried: its own error tells more. */
export function isOutdated(version: string): boolean {
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  const at = parts?.findIndex((part, i) => part !== OLDEST[i]) ?? -1;
  return at >= 0 && parts![at]! < OLDEST[at]!;
}

/** Claude Code's environment: with an API key in it, it would bill the key instead of the student's plan. */
export function environment({ apiKey }: Pick<Run, "apiKey">): NodeJS.ProcessEnv {
  const { ANTHROPIC_API_KEY, ...env } = process.env;
  return { ...env, ...(apiKey && { ANTHROPIC_API_KEY }) };
}

/** Who is signed in to Claude Code; empty when it does not say. */
export async function signedIn(path: string, env: NodeJS.ProcessEnv): Promise<{ loggedIn?: boolean; email?: string; orgId?: string }> {
  // With nobody signed in it fails, and says so all the same.
  const said = await run(path, ["auth", "status"], { env, windowsHide: true, timeout: 10_000 }).catch((error: { stdout?: string }) => error);
  try {
    return JSON.parse(said.stdout ?? "");
  } catch {
    return {};
  }
}

/** Whose Claude is on this PC, as studyAid's server is told: the email itself never leaves it. */
export async function whose(): Promise<ClaudeOf> {
  const path = findClaude();
  if (!path) return "nobody";
  const { loggedIn, email } = await signedIn(path, environment({ apiKey: false }));
  if (loggedIn === false) return "nobody";
  return email ? createHash("sha256").update(email.trim().toLowerCase()).digest("hex") : "unknown";
}
