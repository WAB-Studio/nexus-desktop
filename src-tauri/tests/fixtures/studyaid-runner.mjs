// Stands in for `dist/studyaid.mjs` in tests/flows/studyaid_worker.rs: the same lines, with no Claude. A task's prompt says
// what it does. What it is asked goes to `asked.log`, in the folder it runs in.
import { appendFileSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline";

const send = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const running = new Map();

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, task, run, cancel, forget, whose, cwd } = JSON.parse(line);
  if (whose) return send({ id, whose: "a".repeat(64) });
  if (cancel !== undefined) return running.get(cancel)?.({ kind: "stopped" });
  const log = (what) => {
    mkdirSync(run?.cwd ?? cwd, { recursive: true });
    appendFileSync(`${run?.cwd ?? cwd}/asked.log`, `${what}\n`);
  };
  if (forget) return log(`forget ${forget}`);
  const end = (outcome) => {
    running.delete(id);
    log(`${task.id} ${outcome.kind}`);
    send({ id, result: { startedAt: "2026-01-01T00:00:00Z", durationMs: 1, sessionId: `session of ${task.id}`, usage: null, contextTokens: null, compacted: false, outcome } });
  };
  running.set(id, end);
  log(`${task.id} in ${process.pid}`);
  send({ id, session: `session of ${task.id}` });
  const say = (text) => send({ id, event: "delta", data: { text } });
  const does = {
    answer() {
      send({ id, event: "activity", data: { step: 1, tool: null } });
      say("Hello, ");
      say("Rio");
      setTimeout(() => end({ kind: "done", blocks: ["Hello, Rio"] }), 50);
    },
    hang: () => say("Hmm"),
    die: () => setTimeout(() => process.exit(3), 300),
    limited: () => end({ kind: "usage_limit", resetsAt: null, text: "You've hit your limit" }),
    refused: () => end({ kind: "failed", code: "tools_unavailable", message: "failed" }),
  };
  does[task.message.text]();
}).on("close", () => process.exit());
