// The process that runs studyAid's tasks with the PC's Claude Code: its own bundle, so the bar's doesn't load it. Lines
// as in lines.ts. The Rust core starts it on demand and stops it by closing stdin: the tasks still running are stopped,
// each answers, and the process exits.
import { createInterface } from "node:readline";

import { whose } from "./claude.js";
import type { CancelRequest, ForgetRequest, Line, TaskRequest, WhoseRequest } from "./lines.js";
import { forgetSessions, runTask } from "./run.js";
import { sweep } from "./sweep.js";

void sweep();

const send = (line: Line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const running = new Map<number, AbortController>();

const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  const request = parse(line);
  if (!request) return;
  if ("cancel" in request) return running.get(request.cancel)?.abort();
  if ("forget" in request) return forgetSessions(request.forget, request.cwd);
  if ("whose" in request) return send({ id: request.id, whose: await whose() });
  const { id } = request;
  const stop = new AbortController();
  running.set(id, stop);
  const result = await runTask(request, stop.signal, (event) => send({ id, ...event }));
  running.delete(id);
  send({ id, result });
});
lines.on("close", () => {
  for (const stop of running.values()) stop.abort();
});

/** Nothing for what is not a request: nobody waits for its answer, and throwing here would end the other tasks. */
function parse(line: string): TaskRequest | WhoseRequest | CancelRequest | ForgetRequest | null {
  try {
    const request = JSON.parse(line);
    return typeof request === "object" ? request : null;
  } catch {
    return null;
  }
}
