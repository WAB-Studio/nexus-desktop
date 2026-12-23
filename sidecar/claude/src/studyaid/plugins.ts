import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { AgentTask } from "studyaid-client/agent-task";

import { SKILLS_PREFIX } from "./sweep.js";

export interface Skills {
  /** Removed when the task ends. */
  dir: string;
  plugins: string[];
  names: string[];
}

/** The task's skills as Claude Code reads them: local plugins on disk, each skill named `<plugin>:<skill>`. */
export async function writeSkills(skills: AgentTask["skills"]): Promise<Skills | null> {
  if (!skills.length) return null;
  const dir = await mkdtemp(join(tmpdir(), SKILLS_PREFIX));
  for (const { path, text } of skills) {
    await mkdir(join(dir, dirname(path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  const plugin = (path: string) => path.split("/")[0]!;
  return {
    dir,
    plugins: [...new Set(skills.map(({ path }) => join(dir, plugin(path))))],
    names: skills.map(({ path }) => `${plugin(path)}:${basename(dirname(path))}`),
  };
}
