import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

let found: string | undefined;

/**
 * The PC's Claude Code, which holds the subscription session. The SDK's own copy of Claude Code
 * (~360 MB) is not shipped. Native installs leave `claude.exe` on the PATH; npm installs leave a
 * `claude.cmd` shim (and a bash one) next to `node_modules/@anthropic-ai/claude-code/bin/claude.exe`,
 * which is used directly: the shims need a shell.
 */
export function findClaude(): string | undefined {
  // Asked on every request: the path found is kept while the file is there, so `reg.exe` doesn't run each time.
  if (found && existsSync(found)) return found;
  for (const dir of searchDirs()) {
    for (const candidate of [
      join(dir, "claude.exe"),
      join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
    ]) {
      if (existsSync(candidate)) return (found = candidate);
    }
  }
  return (found = undefined);
}

let asked: { file: string; version: Promise<string> } | undefined;

/** What `claude --version` says; empty when it does not. */
export async function claudeVersion(path: string): Promise<string> {
  // Asked again when it is updated while Nexus runs.
  const file = `${path} ${(await stat(path)).mtimeMs}`;
  if (asked?.file !== file) {
    const said = promisify(execFile)(path, ["--version"], { windowsHide: true, timeout: 10_000 });
    asked = { file, version: said.then((r) => r.stdout.trim(), () => "") };
  }
  return asked.version;
}

/**
 * The process PATH first. Started from a shortcut, Nexus may carry an older PATH than a new terminal, so the
 * user's and the machine's PATH as saved in the registry follow, then the usual install folders.
 */
function searchDirs(): string[] {
  const home = homedir();
  const env = process.env;
  return [
    ...(env.PATH ?? "").split(delimiter),
    ...registryPath("HKCU\\Environment"),
    ...registryPath("HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"),
    join(home, ".local", "bin"),
    join(home, ".npm-global"),
    env.APPDATA ? join(env.APPDATA, "npm") : "",
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Programs", "claude") : "",
  ].filter(Boolean);
}

function registryPath(key: string): string[] {
  if (process.platform !== "win32") return [];
  try {
    const output = execFileSync("reg", ["query", key, "/v", "Path"], {
      encoding: "utf8",
      windowsHide: true,
    });
    const value = /\sPath\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(output)?.[1] ?? "";
    // `%USERPROFILE%\…` and the like, as Windows expands them.
    const expanded = value.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole);
    return expanded.split(";").map((dir) => dir.trim());
  } catch {
    return [];
  }
}
