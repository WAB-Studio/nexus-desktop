// The flows (`studyaid-client/flow`): a tutor's turn, a submission being graded… Each runs on the server, whoever started
// it, so it goes on with the view hidden or the window closed, and whatever screen it belongs to, on any of the student's
// computers, finds it again with all it said so far.
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FlowInfo, FlowStream } from "studyaid-client/flow";
import type { AnyFlow, FlowArgs, FlowName, FlowValue } from "studyaid-client/flows";
import { keys } from "./client";
import { ApiError, request, stream, url } from "./server";

const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 10_000;
/** A start that may not have arrived is sent again this many times: the same key is the same flow. */
const START_AGAIN = 2;

/** What a flow says, and when (`at`). */
type Said<F extends AnyFlow> = Extract<FlowStream<F>, { event: "said" }>["data"];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** The server did not get it, or its answer was lost: it said nothing against it. */
const isLost = (error: unknown) => error instanceof ApiError && ["unreachable", "restarting"].includes(error.code);

/** Resolves once the server took it; a refusal rejects. */
export async function startFlow<F extends FlowName>(flow: F, args: FlowArgs<F>): Promise<FlowInfo<F>> {
  const body = { flow, args, key: crypto.randomUUID() };
  for (let tries = 1; ; tries++) {
    try {
      return await request<FlowInfo<F>>("POST", { path: "/api/flows", shape: `/api/flows ${flow}` }, body);
    } catch (error) {
      if (!isLost(error) || tries > START_AGAIN) throw error;
      await sleep(tries * FIRST_RETRY_MS);
    }
  }
}

/** All it said and says, and at its end its value, or the error it ended with. A stream that breaks goes on from where it
 * was; `signal` leaves it, and the flow goes on. */
export async function* followFlow<F extends AnyFlow>(id: string, signal?: AbortSignal): AsyncGenerator<Said<F>, FlowValue<F>> {
  let after = 0;
  let wait = FIRST_RETRY_MS;
  while (!signal?.aborted) {
    try {
      for await (const { event, data } of stream<FlowStream<F>>(url`/api/flows/${id}/events`, { after }, { signal, always: true })) {
        if (event === "ended") return data.value;
        if (event === "failed") throw new ApiError("flow_failed", data.message, data.status);
        after = data.seq;
        wait = FIRST_RETRY_MS;
        yield data;
      }
    } catch (error) {
      if (!isLost(error)) throw error;
    }
    if (signal?.aborted) break;
    await sleep(wait);
    wait = Math.min(wait * 2, MAX_RETRY_MS);
  }
  throw new ApiError("left", "");
}

export const stopFlow = (id: string) => request<void>("POST", url`/api/flows/${id}/cancel`, undefined, { always: true });

/** The value of one that runs already. */
export async function watchedValue<F extends AnyFlow>(id: string): Promise<FlowValue<F>> {
  const said = followFlow<F>(id);
  for (;;) {
    const { done, value } = await said.next();
    if (done) return value;
  }
}

/** Runs a flow for its value, for one whose answer is all that matters (a word looked up). */
export const flowValue = async <F extends FlowName>(flow: F, args: FlowArgs<F>) => watchedValue<F>((await startFlow(flow, args)).id);

export const runningFlows = () => request<FlowInfo[]>("GET", url`/api/flows`);
const NONE: FlowInfo[] = [];
/** The ones that run, of any computer; the news bring them when they change (live.tsx). */
export const useRunningFlows = () => useQuery({ queryKey: keys.flows, queryFn: runningFlows }).data ?? NONE;

/** What runs: its name, what it was given and since when; `id` once the server took it. */
export type Running<F extends AnyFlow> = Pick<FlowInfo<F>, "flow" | "args" | "startedAt"> & { id?: string };

interface Following {
  id?: string;
  taken: Promise<FlowInfo>;
  leave: AbortController;
}

interface Options<F extends AnyFlow, S> {
  /** Whether a flow that runs is this screen's (its exercise's). */
  mine: (args: FlowArgs<F>) => boolean;
  /** What is on screen is `initial` and each event over it: a flow found again starts over from there. */
  initial: S;
  reduce: (state: S, said: Said<F>) => S;
  /** Each event, heard again too when the flow is found again: to ask for what it changed. */
  onEvent?: (said: Said<F>) => void;
  /** It ended, well or not. What it changed is asked again here, before its live text goes, so nothing blinks. */
  onEnd?: () => Promise<unknown> | void;
}

/** A flow on screen: the one it starts, or the one of its own that runs. */
export function useFlow<F extends AnyFlow, S>(flows: readonly F[], options: Options<F, S>) {
  const { mine } = options;
  const found = useRunningFlows().find(
    (info): info is FlowInfo<F> => (flows as readonly string[]).includes(info.flow) && mine(info.args as FlowArgs<F>),
  );
  const [live, setLive] = useState<{ info: Running<F>; state: S } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  // The run being followed: what any other one says is late.
  const following = useRef<Following | null>(null);
  // The list may still have it for a moment.
  const ended = useRef<string>(undefined);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  /** Whether the server took it. */
  const follow = useCallback(async (info: Running<F>, taken: Promise<FlowInfo<F>>) => {
    const run: Following = { id: info.id, taken, leave: new AbortController() };
    following.current = run;
    const end = async (failed: ApiError | null) => {
      if (following.current !== run) return;
      setError(failed);
      await Promise.allSettled([latest.current.onEnd?.()]);
      if (following.current !== run) return;
      ended.current = run.id;
      following.current = null;
      setLive(null);
    };
    setError(null);
    setLive({ info, state: latest.current.initial });
    try {
      const { id, startedAt } = await taken;
      run.id = id;
      if (following.current === run) setLive((live) => live && { ...live, info: { ...info, id, startedAt } });
      void listen(id);
      return true;
    } catch (refused) {
      await end(refused as ApiError);
      return false;
    }

    async function listen(id: string) {
      let heard = false;
      try {
        for await (const said of followFlow<F>(id, run.leave.signal)) {
          if (following.current !== run) return;
          heard = true;
          setLive((live) => live && { ...live, state: latest.current.reduce(live.state, said) });
          latest.current.onEvent?.(said);
        }
        await end(null);
      } catch (error) {
        // One found that is no longer there ended meanwhile: that is not an error.
        const { code, status } = error as ApiError;
        const gone = info.id !== undefined && !heard && code === "refused" && status === 410;
        await end(gone ? null : (error as ApiError));
      }
    }
  }, []);

  // One already running: started before the window closed, before the view was hidden, on another computer or by the server.
  const id = found?.id;
  const running = live !== null;
  useEffect(() => {
    if (following.current) return;
    if (found && found.id !== ended.current) void follow(found, Promise.resolve(found));
    // It ended while the view was hidden.
    else if (running) void Promise.resolve(latest.current.onEnd?.()).finally(() => setLive(null));
  }, [id, running, follow]);
  useEffect(
    () => () => {
      following.current?.leave.abort();
      following.current = null;
    },
    [],
  );

  return {
    /** What the flow said so far; `null` when none runs. */
    live: live && live.state,
    /** The flow itself. */
    info: live && live.info,
    running,
    error,
    /** One at a time: with one running it does nothing. Answers, once it is known, whether the server took it. */
    start: useCallback(
      async <G extends F & FlowName>(flow: G, args: FlowArgs<G>) => {
        if (following.current) return false;
        const info = { flow, args, startedAt: Date.now() } as unknown as Running<F>;
        return follow(info, startFlow(flow, args) as Promise<unknown> as Promise<FlowInfo<F>>);
      },
      [follow],
    ),
    /** It ends when the server has stopped it. */
    stop: useCallback(async () => {
      const run = following.current;
      const taken = await run?.taken.catch(() => null);
      if (taken && following.current === run) await stopFlow(taken.id).catch(setError);
    }, []),
  };
}
