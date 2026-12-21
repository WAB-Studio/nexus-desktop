// A flow on screen: a tutor's turn, a submission being graded… It runs in the core, so it goes on while the view is
// hidden or the window closed, and whatever screen it belongs to finds it again, with all it said so far.
import { useCallback, useEffect, useRef, useState } from "react";
import type { FlowArgs, FlowEvent, FlowName } from "studyaid-client/flows";
import { ApiError, flowError, runFlow, stopFlow, watchFlow, type FlowInfo, type FlowMessage } from "../../api/studyaid";
import { useRunningFlows } from "./live";

type Take<F extends FlowName> = (message: FlowMessage<F>) => void;

interface Options<F extends FlowName, S> {
  /** Whether a flow that runs is this screen's (its exercise's). */
  mine: (args: FlowArgs<F>) => boolean;
  /** What is on screen is `initial` and each event over it (never null): a flow found again starts over from there. */
  initial: S;
  reduce: (state: S, event: FlowEvent<F>) => S;
  /** It ended, well or not. What it changed is asked again here, before its live text goes, so nothing blinks. */
  onEnd?: () => Promise<unknown> | void;
}

export function useFlow<F extends FlowName, S>(flows: readonly F[], { mine, initial, reduce, onEnd }: Options<F, S>) {
  const found = useRunningFlows().find(
    (info): info is FlowInfo<F> => (flows as readonly string[]).includes(info.flow) && mine(info.args as FlowArgs<F>),
  );
  const [live, setLive] = useState<S | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  // The run being followed: a message of any other one is late. `id` once the server took it.
  const following = useRef<{ id?: string } | null>(null);
  // The core's list may still have it for a moment.
  const ended = useRef<string>(undefined);
  const latest = useRef({ initial, reduce, onEnd });
  useEffect(() => {
    latest.current = { initial, reduce, onEnd };
  });

  const follow = useCallback(async (open: (take: Take<F>) => Promise<FlowInfo | void>, id?: string) => {
    const run: { id?: string } = { id };
    following.current = run;
    const end = async (failed: ApiError | null) => {
      if (following.current !== run) return;
      setError(failed);
      await Promise.allSettled([opened, latest.current.onEnd?.()]);
      if (following.current !== run) return;
      ended.current = run.id;
      following.current = null;
      setLive(null);
    };
    setError(null);
    setLive(latest.current.initial);
    const take: Take<F> = (message) => {
      if (following.current !== run) return;
      if (message.kind === "event") setLive((state) => (state === null ? null : latest.current.reduce(state, message)));
      else void end(message.kind === "failed" ? flowError(message) : null);
    };
    const opened = Promise.resolve()
      .then(() => open(take))
      .then((info) => {
        if (info) run.id = info.id;
      });
    // A flow found again that is no longer there ended meanwhile: that is not an error.
    await opened.catch((refused: ApiError) => end(id ? null : refused));
  }, []);

  // One already running: started before the window closed, before the view was hidden, or by the core.
  const id = found?.id;
  const running = live !== null;
  useEffect(() => {
    if (following.current) return;
    if (id && id !== ended.current) void follow((take) => watchFlow(id, take), id);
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
    live,
    running,
    error,
    /** One at a time: with one running it does nothing. */
    start: useCallback(
      async <G extends F>(flow: G, args: FlowArgs<G>) => {
        if (following.current) return;
        await follow((take) => runFlow(flow, args, take as Take<G>));
      },
      [follow],
    ),
    /** It ends when the server has stopped it. */
    stop: useCallback(async () => {
      const id = following.current?.id;
      if (id) await stopFlow(id).catch(setError);
    }, []),
  };
}
