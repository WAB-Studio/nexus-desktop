import { CLIENT_HEADER, CONTRACT_VERSION, TASK_HEADER } from "studyaid-client/protocol";
import { z } from "zod";

/** Where the core's local proxy is and how this task runs; the task itself is the server's (`AgentTaskSchema`). */
export const RunSchema = z.object({
  /** The proxy: `/mcp` and `/api/sdk-sessions/:id` are the server's; `/draw/blocks` and `/draw/logos`, the core's own. */
  base: z.string().regex(/^http:\/\/127\.0\.0\.1:\d+$/),
  key: z.string().min(1),
  /** The student's own folder, always the same: Claude Code files the sessions kept on this PC under it. */
  cwd: z.string().min(1),
  /** Bill the student's API key instead of their Claude plan: only when Nexus's setting says so. */
  apiKey: z.boolean().default(false),
});
export type Run = z.infer<typeof RunSchema>;

export const headers = (run: Run, taskId: string) => ({
  Authorization: `Bearer ${run.key}`,
  [CLIENT_HEADER]: String(CONTRACT_VERSION),
  [TASK_HEADER]: taskId,
});
