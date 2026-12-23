// A flow on screen: a tutor's turn, a submission being graded… It runs in the core, so it goes on while the view is
// hidden or the window closed, and whatever screen it belongs to finds it again, with all it said so far.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FlowArgs, FlowEvent, FlowName } from "studyaid-client/flows";
import { ApiError, flowError, runFlow, stopFlow, watchFlow, type FlowInfo, type FlowMessage } from "../../api/studyaid";
import { useRunningFlows } from "./live";

type Take<F extends FlowName> = (message: FlowMessage<F>) => void;

/** What runs: its name, what it was given and since when; `id` once the server took it. */
export type Running<F extends FlowName> = Omit<FlowInfo<F>, "id"> & { id?: string };

interface Following {
  id?: string;
  opened: Promise<void>;
}

interface Options<F extends FlowName, S> {
  /** Whether a flow that runs is this screen's (its exercise's). */
  mine: (args: FlowArgs<F>) => boolean;
  /** What is on screen is `initial` and each event over it: a flow found again starts over from there. */
  initial: S;
  reduce: (state: S, event: FlowEvent<F>, atMs: number) => S;
  /** Each event, heard again too when the flow is found again: to ask for what it changed. */
  onEvent?: (event: FlowEvent<F>) => void;
  /** It ended, well or not. What it changed is asked again here, before its live text goes, so nothing blinks. */
  onEnd?: () => Promise<unknown> | void;
}

export function useFlow<F extends FlowName, S>(flows: readonly F[], options: Options<F, S>) {
  const { mine } = options;
  const found = useRunningFlows().find(
    (info): info is FlowInfo<F> => (flows as readonly string[]).includes(info.flow) && mine(info.args as FlowArgs<F>),
  );
  const [live, setLive] = useState<{ info: Running<F>; state: S } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  // The run being followed: a message of any other one is late. `id` once the server took it.
  const following = useRef<Following | null>(null);
  // The core's list may still have it for a moment.
  const ended = useRef<string>(undefined);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  /** Whether the server took it. */
  const follow = useCallback(async (info: Running<F>, open: (take: Take<F>) => Promise<FlowInfo<F> | void>) => {
    const take: Take<F> = (message) => {
      if (following.current !== run) return;
      if (message.kind !== "event") return void end(message.kind === "failed" ? flowError(message) : null);
      setLive((live) => live && { ...live, state: latest.current.reduce(live.state, message, message.atMs) });
      latest.current.onEvent?.(message);
    };
    const run: Following = {
      id: info.id,
      opened: Promise.resolve()
        .then(() => open(take))
        .then((taken) => {
          if (!taken || following.current !== run) return;
          run.id = taken.id;
          setLive((live) => live && { ...live, info: taken });
        }),
    };
    following.current = run;
    const end = async (failed: ApiError | null) => {
      if (following.current !== run) return;
      setError(failed);
      await Promise.allSettled([run.opened, latest.current.onEnd?.()]);
      if (following.current !== run) return;
      ended.current = run.id;
      following.current = null;
      setLive(null);
    };
    setError(null);
    setLive({ info, state: latest.current.initial });
    try {
      await run.opened;
      return true;
    } catch (refused) {
      // A flow found again that is no longer there ended meanwhile: that is not an error.
      await end(info.id ? null : (refused as ApiError));
      return false;
    }
  }, []);

  // One already running: started before the window closed, before the view was hidden, or by the core.
  const id = found?.id;
  const running = live !== null;
  useEffect(() => {
    if (following.current) return;
    if (found && found.id !== ended.current) void follow(found, (take) => watchFlow(found.id, take));
    // It ended while the view was hidden.
    else if (running) void Promise.resolve(latest.current.onEnd?.()).finally(() => setLive(null));
  }, [id, running, follow]);
  useEffect(
    () => () => {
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
      async <G extends F>(flow: G, args: FlowArgs<G>) => {
        if (following.current) return false;
        const info = { flow, args, background: false, startedMs: Date.now() } as unknown as Running<F>;
        return follow(info, (take) => runFlow(flow, args, take as Take<G>) as Promise<FlowInfo<F>>);
      },
      [follow],
    ),
    /** It ends when the server has stopped it. */
    stop: useCallback(async () => {
      const run = following.current;
      await run?.opened.catch(() => {});
      if (run?.id && following.current === run) await stopFlow(run.id).catch(setError);
    }, []),
  };
}
