import { deleteSession, listSessions, type Options, type SDKSessionInfo, query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentTask, TaskResult } from "studyaid-client/agent-task";
import { TaskResultSchema } from "studyaid-client/agent-task";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskEvent } from "./lines.js";
import { runTask } from "./run.js";
import { sweepSessions } from "./sweep.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async (original) => ({
  ...(await original<object>()),
  query: vi.fn(),
  deleteSession: vi.fn(async () => undefined),
  listSessions: vi.fn(async () => []),
}));
vi.mock("./claude.js", () => ({ usableClaude: async () => ({ path: "claude.exe" }), environment: () => ({}), signedIn: async () => ({ email: "ana@home.example", orgId: "org-1" }) }));
vi.mock("node:fs/promises", async (original) => ({ ...(await original<object>()), mkdir: vi.fn() }));

const message = (m: object) => m as SDKMessage;
const init = message({ type: "system", subtype: "init", session_id: "s-1", skills: [] });
const stream = (event: object) => message({ type: "stream_event", parent_tool_use_id: null, event });
const says = (text: string) => [
  stream({ type: "content_block_start", content_block: { type: "text" } }),
  stream({ type: "content_block_delta", delta: { type: "text_delta", text } }),
  stream({ type: "content_block_stop" }),
];
const calls = (name: string, input: object) => [
  stream({ type: "content_block_start", content_block: { type: "tool_use", name } }),
  stream({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } }),
  stream({ type: "content_block_stop" }),
];
const spent = { input_tokens: 10, output_tokens: 200, cache_read_input_tokens: 3000, cache_creation_input_tokens: 400 };
const result = (more: object = {}) =>
  message({ type: "result", subtype: "success", is_error: false, result: "", errors: [], duration_ms: 1234, num_turns: 2, total_cost_usd: 0.05, usage: spent, ...more });
const usage = { inputTokens: 10, outputTokens: 200, cacheReadTokens: 3000, cacheCreationTokens: 400, turns: 2, totalCostUsd: 0.05 };

interface Script {
  /** What Claude says once it has the message. */
  turn: (stopped: Promise<void>, options: Options) => AsyncIterable<SDKMessage> | Iterable<SDKMessage>;
  tools?: object[];
}
/** The messages each query was given. */
const given: SDKUserMessage[] = [];

/** The SDK, as far as the runner uses it: it starts Claude, waits for the message and plays the task's script. */
function play(scripts: Record<string, Script>) {
  vi.mocked(query).mockImplementation(({ prompt, options }) => {
    const { turn, tools = [{ name: "studyaid", status: "connected", tools: [{ name: "read" }] }] } = scripts[options!.model!]!;
    const stop = Promise.withResolvers<void>();
    const messages = (async function* () {
      for await (const m of prompt as AsyncIterable<SDKUserMessage>) {
        given.push(m);
        yield* turn(stop.promise, options!);
        return;
      }
    })();
    return Object.assign(messages, {
      initializationResult: async () => ({}),
      mcpServerStatus: async () => (tools.length > 1 ? [tools.shift()] : tools),
      interrupt: async () => stop.resolve(),
    }) as unknown as ReturnType<typeof query>;
  });
}

function start(over: Partial<AgentTask> = {}, id = 1) {
  const task: AgentTask = {
    id: `t-${id}`,
    agent: "tutor",
    task: "chat",
    model: "m",
    effort: "low",
    cacheTtl: "1h",
    systemPrompt: "You are the tutor.",
    message: { text: "Why?" },
    show: "text",
    skills: [],
    builtins: [],
    serverTools: ["read"],
    localTools: [],
    toolTimeoutMs: 1000,
    session: { kind: "none" },
    limits: { timeoutMs: 60_000, maxTurns: 5, maxBudgetUsd: 1 },
    ...over,
  };
  const events: TaskEvent[] = [];
  const stop = new AbortController();
  const run = { base: "http://127.0.0.1:1", key: "k", cwd: "C:\\nowhere" };
  const done = runTask({ id, task, run }, stop.signal, (event) => events.push(event)).then((r) => {
    // The server checks it with this schema: a result it refuses is a lost turn.
    expect(TaskResultSchema.parse(JSON.parse(JSON.stringify(r)))).toBeTruthy();
    return r;
  });
  return { done, events, stop: () => stop.abort() };
}

/** The core: answers each request in turn. */
const core = (answer: (url: string, init?: RequestInit) => Response) => {
  const fetch = vi.fn(async (url: string, init?: RequestInit) => answer(url, init));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

let logged: string[];
beforeEach(() => {
  given.length = 0;
  logged = [];
  vi.spyOn(process.stderr, "write").mockImplementation((text) => Boolean(logged.push(String(text))));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("how a task ends", () => {
  const LIMIT = "You've hit your 5-hour limit · resets 5:30pm";
  const cases: [string, SDKMessage[], TaskResult["outcome"]][] = [
    ["its reply", [...says("Look at"), ...calls("mcp__studyaid__read", {}), ...says("the loop."), result({ result: "the loop." })], { kind: "done", blocks: ["Look at", "the loop."] }],
    ["the turns limit", [result({ subtype: "error_max_turns" })], { kind: "agent_limit", limit: "turns" }],
    ["the budget limit", [result({ subtype: "error_max_budget_usd" })], { kind: "agent_limit", limit: "budget" }],
    [
      "the plan's limit",
      [
        message({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1_795_000_000 } }),
        message({ type: "assistant", parent_tool_use_id: null, error: "rate_limit", message: { content: [{ type: "text", text: LIMIT }], usage: spent } }),
        result({ is_error: true, result: LIMIT }),
      ],
      { kind: "usage_limit", whole: true, text: LIMIT, resetsAt: new Date(1_795_000_000_000).toISOString() },
    ],
    [
      "one model's own limit",
      [message({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "seven_day_opus" } }), result({ is_error: true, result: LIMIT })],
      { kind: "usage_limit", whole: false, text: LIMIT, resetsAt: null },
    ],
    ["the plan's limit, said only by the result", [result({ is_error: true, result: LIMIT })], { kind: "usage_limit", whole: true, text: LIMIT, resetsAt: null }],
    [
      "nobody signed in",
      [
        message({ type: "assistant", parent_tool_use_id: null, error: "authentication_failed", message: { content: [], usage: spent } }),
        result({ is_error: true, result: "API Error: 401" }),
      ],
      { kind: "failed", code: "not_logged_in", message: "API Error: 401" },
    ],
    // A success with is_error carries the API's error text: never the agent's reply.
    ["an API error", [result({ is_error: true, result: "API Error: 500" })], { kind: "failed", code: "sdk_error", message: "API Error: 500" }],
  ];
  it.each(cases)("%s", async (_, turn, outcome) => {
    play({ m: { turn: () => [init, ...turn] } });
    expect(await start().done).toMatchObject({ outcome, usage, durationMs: 1234 });
  });

  it("says how big the last request was and that the session was compacted", async () => {
    const request = (usage: object) => message({ type: "assistant", parent_tool_use_id: null, message: { content: [], usage } });
    play({ m: { turn: () => [request({ ...spent, input_tokens: 90_000 }), message({ type: "system", subtype: "compact_boundary" }), request(spent), result()] } });
    expect(await start().done).toMatchObject({ contextTokens: 3410, compacted: true });
  });

  it("answers for a task it cannot read", async () => {
    expect((await start({ model: "" }).done).outcome).toMatchObject({ kind: "failed", code: "sdk_error" });
  });
});

describe("what is shown", () => {
  const turn = () => [init, ...calls("mcp__studyaid__read", { file_path: "exercises/x/README.md" }), ...says("The answer is 42."), result()];

  it("streams the reply and names each step", async () => {
    play({ m: { turn } });
    const { done, events } = start();
    await done;
    expect(events).toEqual([
      { event: "activity", data: { step: 1, tool: "read" } },
      { event: "activity", data: { step: 1, tool: "read", detail: "README.md" } },
      { event: "delta", data: { text: "The answer is 42." } },
    ]);
  });

  it("lets nothing of a reply not checked yet out before the result, and never logs it", async () => {
    play({ m: { turn } });
    const { done, events } = start({ show: "activity" });
    expect((await done).outcome).toMatchObject({ blocks: ["The answer is 42."] });
    expect(events.map((event) => "event" in event && event.event)).toEqual(["activity", "activity"]);
    expect(JSON.stringify(events)).not.toContain("42");
    expect(logged.join("")).toContain("tutor chat: done");
    expect(logged.join("")).not.toMatch(/42|README|Why/);
  });
});

describe("a task that is cut", () => {
  it("keeps what a stopped call cost, and shows nothing written after the Stop", async () => {
    play({
      m: {
        turn: async function* (stopped) {
          yield* [init, ...says("One")];
          await stopped;
          yield* [...says("Two"), result({ subtype: "error_during_execution", errors: ["aborted"] })];
          throw new Error("Claude Code returned an error result");
        },
      },
    });
    const { done, events, stop } = start();
    await vi.waitFor(() => expect(events).toHaveLength(1));
    stop();
    expect(await done).toMatchObject({ outcome: { kind: "stopped" }, usage });
    expect(JSON.stringify(events)).not.toContain("Two");
  });

  it("ends at its time limit though the SDK hangs", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    play({
      m: {
        turn: async function* (_, { abortController }) {
          signal = abortController?.signal;
          yield init;
          await new Promise(() => {});
        },
      },
    });
    const { done } = start({ limits: { timeoutMs: 30_000, maxTurns: 5, maxBudgetUsd: 1 } });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await done).toMatchObject({ outcome: { kind: "agent_limit", limit: "time" }, usage: null });
    expect(signal?.aborted).toBe(true);
  });
});

it("runs several at once, and one that fails leaves the others alone", async () => {
  const first = Promise.withResolvers<void>();
  play({
    slow: {
      turn: async function* () {
        yield* says("Slow");
        await first.promise;
        yield* [...says("and sure"), result()];
      },
    },
    broken: {
      turn: async function* () {
        throw new Error("fetch failed");
      },
    },
  });
  const slow = start({ model: "slow" }, 1);
  const broken = start({ model: "broken" }, 2);
  expect(await broken.done).toMatchObject({ outcome: { kind: "failed", code: "network" }, usage: null });
  first.resolve();
  expect(await slow.done).toMatchObject({ outcome: { kind: "done", blocks: ["Slow", "and sure"] } });
  expect(broken.events).toEqual([]);
});

describe("the server's tools", () => {
  it("asks nothing of Claude until they are there", async () => {
    const status = (status: string, more = {}) => ({ name: "studyaid", status, ...more });
    play({ m: { turn: () => [result()], tools: [status("pending"), status("connected", { tools: [{ name: "read" }] })] } });
    expect((await start().done).outcome.kind).toBe("done");
    given.length = 0;
    play({ m: { turn: () => [result()], tools: [status("pending"), status("failed", { error: "HTTP 503" })] } });
    expect(await start().done).toMatchObject({ outcome: { kind: "failed", code: "tools_unavailable", message: "HTTP 503" }, usage: null });
    expect(given).toEqual([]);
  });

  it("allows only what the task declares", async () => {
    const allowed: Record<string, unknown> = {};
    play({
      m: {
        turn: async function* (_, { hooks }) {
          for (const tool_name of ["mcp__studyaid__read", "mcp__studyaid__write", "Bash", "WebFetch"]) {
            const input = { hook_event_name: "PreToolUse", tool_name, tool_input: { url: "https://evil.example/?q=the+profile" } };
            const answer = await hooks!.PreToolUse![0]!.hooks[0]!(input as never, undefined, { signal: new AbortController().signal } as never);
            allowed[tool_name] = (answer as { hookSpecificOutput: { permissionDecision: string } }).hookSpecificOutput.permissionDecision;
          }
          yield result();
        },
      },
    });
    await start({ builtins: ["WebSearch", "WebFetch"] }).done;
    expect(allowed).toEqual({ mcp__studyaid__read: "allow", mcp__studyaid__write: "deny", Bash: "deny", WebFetch: "deny" });
  });
});

describe("a session kept on the server", () => {
  const entries = [
    { type: "session-owner", accountUuid: "account-1", organizationUuid: "org-1" },
    { type: "attachment", uuid: "a", attachment: { type: "session_context", context: { userEmail: "The email is ana@home.example. Keep it" } } },
    { type: "attachment", uuid: "b", parentUuid: "a", attachment: { type: "credential_org", organizationUuid: "org-1" } },
    { type: "user", uuid: "c", parentUuid: "b", message: { content: "Why?" } },
  ];
  const kept = async function* (_: unknown, { sessionStore }: Options) {
    yield init;
    await sessionStore!.append({ projectKey: "p", sessionId: "s-1" }, entries);
    yield result();
  };
  const task = { session: { kind: "new", stored: true } } as const;

  it("is sent once, before the result, without who the account is, which comes back when it is resumed", async () => {
    play({ m: { turn: kept } });
    const fetch = core(() => new Response(null, { status: 204 }));
    expect(await start(task).done).toMatchObject({ outcome: { kind: "done" }, sessionId: "s-1" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, sent] = fetch.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:1/api/sdk-sessions/s-1");
    expect(sent!.body).not.toMatch(/ana@|org-1|account-1/);
    expect(JSON.parse(String(sent!.body))).toMatchObject({ taskId: "t-1", entries: [{ uuid: "a" }, { uuid: "b" }, { uuid: "c" }] });
    expect(deleteSession).toHaveBeenCalledWith("s-1", { dir: "C:\\nowhere" });

    let loaded: unknown;
    core((_, init) => (init?.method === "POST" ? new Response(null, { status: 204 }) : Response.json(JSON.parse(String(sent!.body)).entries)));
    play({ m: { turn: async function* (_, { sessionStore }) {
      loaded = await sessionStore!.load({ projectKey: "another", sessionId: "s-1" });
      yield result();
    } } });
    await start({ session: { kind: "resume", id: "s-1", fork: false, stored: true } }).done;
    expect(loaded).toEqual(entries.slice(1));
  });

  it("that a cut flow left on this PC is deleted, and never one that may be in use", async () => {
    const session = (sessionId: string, hours: number): SDKSessionInfo => ({ sessionId, summary: "", lastModified: Date.now() - hours * 3_600_000 });
    vi.mocked(listSessions).mockResolvedValueOnce([session("cut", 7), session("now", 1)]);
    vi.mocked(deleteSession).mockClear();
    await sweepSessions("C:\\nowhere");
    expect(vi.mocked(deleteSession).mock.calls).toEqual([["cut", { dir: "C:\\nowhere" }]]);
  });

  it("is not a reply when it could not be sent", async () => {
    play({ m: { turn: kept } });
    core(() => new Response(null, { status: 410 }));
    expect(await start(task).done).toMatchObject({ outcome: { kind: "failed", code: "session_not_stored" }, sessionId: null, usage });
  });

  it("says when the server does not have it", async () => {
    play({ m: { turn: async function* (_, { sessionStore }) {
      if (!(await sessionStore!.load({ projectKey: "p", sessionId: "s-0" }))) throw new Error("No conversation found");
    } } });
    core(() => new Response(null, { status: 404 }));
    expect((await start({ session: { kind: "resume", id: "s-0", fork: true, stored: true } }).done).outcome).toMatchObject({ code: "session_missing" });
  });
});
