import type { TaskResult } from "studyaid-client/agent-task";
import type { ClaudeOf } from "studyaid-client/work";

// JSON lines between the Rust core and studyAid's process (main.ts), one per line. Several tasks run at once, told apart
// by `id`: any number of `TaskEvent`s, then exactly one `result`, also for a task cancelled or not valid.

/** `task` is the `AgentTask` as the server sent it; `run`, how this PC runs it (`RunSchema`). Both are checked here. */
export type TaskRequest = { id: number; task: unknown; run: unknown };

/** The student's Stop, or a flow that was cut. The task still answers. */
export type CancelRequest = { cancel: number };

/** Whose Claude is signed in here: answered with `whose`. */
export type WhoseRequest = { id: number; whose: true };

/** Deletes this PC's copies of sessions no turn continues, kept under `cwd`. Nothing is answered. */
export type ForgetRequest = { forget: string[]; cwd: string };

/**
 * `session`: the one the task writes in, for the core, should this process die before the result. The others are for the
 * view, as they are: `delta`, more of the reply; `activity`, a step (`tool` null while Claude thinks) or more about the
 * current one: what the tool works on, or how much of its input is written.
 */
export type TaskEvent =
  | { session: string }
  | { event: "delta"; data: { text: string } }
  | { event: "activity"; data: { step: number; tool: string | null; detail?: string; chars?: number } };

export type Line = { id: number } & (TaskEvent | { result: TaskResult } | { whose: ClaudeOf });
