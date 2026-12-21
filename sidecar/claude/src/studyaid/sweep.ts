import { readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const SKILLS_PREFIX = "nexus-skills-";
/** `claude-resume-*` is the Agent SDK's: the folder of a resumed session, with a copy of the Claude sign-in. */
const PREFIXES = ["claude-resume-", SKILLS_PREFIX];
/** A folder nothing was written in for this long belongs to no running Claude, ours (30 min at most) or another app's. */
const DEAD_MS = 6 * 60 * 60_000;

/** Deletes what a killed process left in the temporary folder: whoever made a folder deletes it on a normal end. */
export async function sweep() {
  for (const name of await readdir(tmpdir()).catch(() => [])) {
    if (!PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
    const dir = join(tmpdir(), name);
    try {
      if (Date.now() - (await lastWrite(dir)) > DEAD_MS) await rm(dir, { recursive: true });
    } catch {
      // Another sidecar is deleting it, or it is in use: the next start looks again.
    }
  }
}

async function lastWrite(dir: string): Promise<number> {
  const inside = await readdir(dir, { recursive: true });
  const times = await Promise.all([dir, ...inside.map((name) => join(dir, name))].map((path) => stat(path)));
  return Math.max(...times.map((s) => s.mtimeMs));
}
