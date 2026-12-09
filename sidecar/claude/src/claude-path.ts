import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/**
 * The PC's Claude Code, which holds the subscription session. The SDK's own copy of Claude Code
 * (~360 MB) is not shipped. Native installs leave `claude.exe` on the PATH; npm installs leave a
 * `claude.cmd` shim next to `node_modules/@anthropic-ai/claude-code/bin/claude.exe`.
 */
export function findClaude(): string | undefined {
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  dirs.push(join(homedir(), ".local", "bin"));
  for (const dir of dirs) {
    for (const candidate of [
      join(dir, "claude.exe"),
      join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}
