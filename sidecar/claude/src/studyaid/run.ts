import { mkdir, rm } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

import { deleteSession, getSessionInfo, query, type Query } from "@anthropic-ai/claude-agent-sdk";
import { type AgentTask, AgentTaskSchema, type TaskResult } from "studyaid-client/agent-task";
import { z } from "zod";

import type { TaskEvent, TaskRequest } from "./lines.js";
import { write } from "../run-log.js";
import { environment, signedIn, usableClaude } from "./claude.js";
import { type Run, RunSchema } from "./core.js";
import { Drawing } from "./draw.js";
import { options, SERVER, userMessage } from "./options.js";
import { Account, failCode, failed, type Outcome } from "./outcome.js";
import { writeSkills } from "./plugins.js";
import { Session } from "./sessions.js";
import { Turn } from "./stream.js";
import { sweepSessions } from "./sweep.js";

/** How long the SDK may take to end once the call is over (its result came, or it was stopped) before it is left behind. */
const GRACE_MS = 5_000;

/** Once for the process, with the first task, which says where they are. */
let swept: Promise<void> | undefined;

/** Who asked for a task: how they stop it, and where what it says goes, to the view and to the log. */
interface Caller {
  stop: AbortSignal;
  emit: (event: TaskEvent) => void;
  log: (text: string) => void;
}

/** Runs one task with the PC's Claude Code. It always answers, and never throws: a failure is a result. */
export async function runTask(request: TaskRequest, stop: AbortSignal, emit: (event: TaskEvent) => void): Promise<TaskResult> {
  const started = new Date();
  const account = new Account();
  let sessionId: string | null = null;
  let outcome: Outcome;
  const parsed = z.object({ task: AgentTaskSchema, run: RunSchema }).safeParse(request);
  if (!parsed.success) outcome = failed("sdk_error", `the task is not valid: ${z.prettifyError(parsed.error)}`);
  else {
    const { task, run } = parsed.data;
    const log = logger(request.id, task);
    log("started");
    try {
      ({ outcome, sessionId } = await perform(task, run, account, { stop, emit, log }));
    } catch (error) {
      outcome = failed(failCode(String(error)), String(error));
    }
    log(summary(outcome, account, started));
  }
  return {
    startedAt: started.toISOString(),
    durationMs: account.durationMs ?? Date.now() - started.getTime(),
    sessionId,
    usage: account.usage,
    contextTokens: account.contextTokens,
    compacted: account.compacted,
    outcome,
  };
}

type Ended = { outcome: Outcome; sessionId: string | null };

async function perform(task: AgentTask, run: Run, account: Account, caller: Caller): Promise<Ended> {
  const { session } = task;
  const claude = await usableClaude();
  if ("code" in claude) return { outcome: failed(claude.code, claude.message), sessionId: null };
  await mkdir(run.cwd, { recursive: true });
  swept ??= sweepSessions(run.cwd);
  // A session of this flow that was kept on this PC only.
  if (session.kind === "resume" && !session.stored && !(await getSessionInfo(session.id, { dir: run.cwd })))
    return { outcome: failed("session_missing", "the session is not on this computer"), sessionId: null };

  const stored = session.kind !== "none" && session.stored ? new Session(task, run, () => signedIn(claude.path, environment(run))) : null;
  const drawing = new Drawing(task, run);
  const skills = await writeSkills(task.skills);
  try {
    const abortController = new AbortController();
    const said = await converse(task, account, caller, abortController, (prompt) =>
      query({ prompt, options: options(task, run, { claude: claude.path, skills, store: stored?.store ?? null, drawing, abortController }) }),
    );
    const unloaded = skills?.names.filter((name) => account.sessionId && !account.skills.includes(name)).length;
    if (unloaded) caller.log(`${unloaded} skills not loaded`);
    let outcome = said.kind === "failed" && stored?.loadFailure ? failed(stored.loadFailure, said.message) : said;
    const logos = drawing.logos();
    if (outcome.kind === "done" && logos) outcome = { ...outcome, logos };
    if (!stored) return { outcome, sessionId: session.kind === "none" ? null : account.sessionId };

    const sent = account.sessionId !== null && (await stored.send(account.sessionId));
    // A new session leaves a copy in the student's profile; one resumed from the server leaves none.
    if (session.kind === "new" && account.sessionId) await deleteSession(account.sessionId, { dir: run.cwd }).catch(() => undefined);
    if (sent) return { outcome, sessionId: account.sessionId };
    if (outcome.kind === "done") outcome = failed("session_not_stored", "the session could not be sent to the server");
    // What the server still has: the session before this task, if it goes on in the same one.
    return { outcome, sessionId: session.kind === "resume" && !session.fork ? session.id : null };
  } finally {
    if (skills) await rm(skills.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

/**
 * The conversation with Claude, from the first message to the last. The student's Stop and the time limit interrupt it,
 * which keeps what it cost (an abort loses it, and on Windows lets Claude go on for seconds); if the SDK does not end by
 * itself after that, it is aborted and left behind.
 */
async function converse(
  task: AgentTask,
  account: Account,
  { stop, emit, log }: Caller,
  abortController: AbortController,
  start: (prompt: AsyncIterable<ReturnType<typeof userMessage>>) => Query,
): Promise<Outcome> {
  if (stop.aborted) return { kind: "stopped" };
  const turn = new Turn(task.show, emit);
  let outcome: Outcome | null = null;
  const go = Promise.withResolvers<boolean>();
  const over = Promise.withResolvers<void>();
  const leftBehind = Promise.withResolvers<null>();
  let grace: NodeJS.Timeout | undefined;
  let asked = false;

  const run = start(
    (async function* () {
      if (!(await go.promise) || outcome) return;
      asked = true;
      yield userMessage(task.message);
      // While it is open the SDK keeps Claude Code's input open, or `interrupt()` would not reach it.
      await over.promise;
    })(),
  );

  /** From here nothing is shown, and the SDK has GRACE_MS to end. */
  const end = (how: Outcome) => {
    outcome ??= how;
    go.resolve(false);
    grace ??= setTimeout(() => {
      abortController.abort();
      leftBehind.resolve(null);
    }, GRACE_MS);
  };
  const cut = (how: Outcome) => {
    if (outcome) return;
    end(how);
    if (asked) void run.interrupt().catch(() => undefined);
  };
  const onStop = () => cut({ kind: "stopped" });
  stop.addEventListener("abort", onStop, { once: true });
  const timer = setTimeout(() => cut({ kind: "agent_limit", limit: "time" }), task.limits.timeoutMs);

  missingTools(run, task.serverTools).then(
    (problem) => (problem === null ? go.resolve(true) : cut(failed("tools_unavailable", problem))),
    // Claude Code did not start: the messages say why.
    () => go.resolve(false),
  );

  let lastAt = Date.now();
  try {
    for (;;) {
      const next = await Promise.race([run.next(), leftBehind.promise]);
      if (!next || next.done) break;
      const m = next.value;
      const before = account.sessionId;
      const how = account.see(m, turn.blocks);
      if (account.sessionId !== before && task.session.kind !== "none") emit({ session: account.sessionId! });
      // A dropped connection: the SDK throws away what was generated and asks again.
      if (m.type === "system" && m.subtype === "api_retry")
        log(`retry ${m.attempt} of ${m.max_retries}: ${m.error} ${m.error_status ?? "with no answer"}, after ${Date.now() - lastAt} ms of silence`);
      lastAt = Date.now();
      if (how) end(how);
      else if (m.type === "stream_event" && !outcome) turn.see(m);
      if (m.type === "result") over.resolve();
    }
  } catch (error) {
    // After an error's result the SDK throws it too.
    outcome ??= failed(failCode(String(error)), String(error));
  } finally {
    clearTimeout(timer);
    clearTimeout(grace);
    stop.removeEventListener("abort", onStop);
    go.resolve(false);
    over.resolve();
  }
  return outcome ?? failed("no_result", "Claude Code ended without a result");
}

/** Why the agent would be without the server's tools; null once they are all there. Asked before anything is spent. */
async function missingTools(run: Query, names: string[]): Promise<string | null> {
  if (!names.length) return null;
  await run.initializationResult();
  for (;;) {
    const server = (await run.mcpServerStatus()).find(({ name }) => name === SERVER);
    if (server?.status === "connected") {
      const missing = names.filter((name) => !server.tools?.some((tool) => tool.name === name));
      return missing.length ? `the server does not offer ${missing.join(", ")}` : null;
    }
    if (server?.status !== "pending") return server?.error ?? server?.status ?? "not configured";
    await sleep(200);
  }
}

/** Deletes this PC's copies of the sessions a flow left behind. */
export async function forgetSessions(ids: string[], cwd: string) {
  // One that is already gone is what was asked.
  for (const id of ids) await deleteSession(id, { dir: cwd }).catch(() => undefined);
}

/** Ids, agents, codes, times and tokens: nothing of what a task says (RNF-11). The names come from the server. */
function logger(id: number, task: AgentTask) {
  const plain = (name: string) => (/^[\w-]{1,64}$/.test(name) ? name : "?");
  const who = `studyaid ${id} (${plain(task.id)}) ${task.agent} ${plain(task.task)}`;
  return (text: string) => write(`${who}: ${text}`);
}

function summary(outcome: Outcome, { usage, contextTokens, compacted }: Account, started: Date): string {
  const how = outcome.kind === "failed" ? outcome.code : outcome.kind === "agent_limit" ? `${outcome.limit} limit` : outcome.kind;
  const spent = usage
    ? `${usage.turns} turns, tokens ${usage.inputTokens} in, ${usage.outputTokens} out, ${usage.cacheReadTokens} cache read, ${usage.cacheCreationTokens} cache written, ${contextTokens ?? 0} of context`
    : "no usage";
  return `${how} in ${Date.now() - started.getTime()} ms, ${spent}${compacted ? ", compacted" : ""}`;
}
