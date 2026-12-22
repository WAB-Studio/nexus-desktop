// The runs of an exercise's tests and of its terminal's commands. They belong to the window, not to the screen: hidden,
// or left for another one, it finds them as they are now.
import { useState, useSyncExternalStore } from "react";
import { OUTPUT_TAIL, type TestId, type TestsView } from "studyaid-client/api";
import type { ConsoleEvent, TestsEvent } from "studyaid-client/stream-events";
import { failure, type ApiError } from "../../../api/studyaid";
import { api, keys } from "../../data/client";
import { queryClient } from "../../data/query";

/** What prints without end shows this often: each time is a screen drawn again. */
const SHOW_MS = 100;

/** Of both streams, in studyAid's next package: its place in the queue (1, the next one; 0, its turn came), and that the
 * student stopped it. */
type QueueEvent = { event: "queued"; data: { position: number } } | { event: "stopped"; data: Record<string, never> };

const IDLE = {
  /** How many there have been. */
  count: 0,
  running: false,
  /** Its place in the queue while it waits. */
  position: 0,
  /** What it printed, only its end when it is long. */
  log: "",
  /** Why it could not run. */
  error: null as string | null,
  stopped: false,
  /** Refused: the server is still at one whose window closed, which can only be stopped. */
  taken: false,
  /** The test that ran alone. */
  alone: null as TestId | null,
  /** The tests after it. */
  tests: null as TestsView | null,
};
export type Run = Readonly<typeof IDLE>;

/** One run at a time, and what the last one left. */
export class Runner {
  private run: Run = IDLE;
  private printed = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopping = false;
  private readonly listeners = new Set<() => void>();

  readonly get = () => this.run;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** With what was printed meanwhile. */
  set(change: Partial<Run>) {
    clearTimeout(this.timer);
    this.timer = undefined;
    const log = (this.run.log + this.printed).slice(-OUTPUT_TAIL);
    this.printed = "";
    this.run = { ...this.run, log, ...change };
    this.listeners.forEach((listener) => listener());
  }

  print(text: string) {
    this.printed = (this.printed + text).slice(-OUTPUT_TAIL);
    this.timer ??= setTimeout(() => this.set({}), SHOW_MS);
  }

  /** On a line of its own; without a text it only ends the last one. */
  line(text = "") {
    const said = this.run.log + this.printed;
    this.print(`${said && !said.endsWith("\n") ? "\n" : ""}${text && `${text}\n`}`);
  }

  /** `start` is what shows from the first moment, and `end` takes what says how it went. */
  async follow<E extends TestsEvent | ConsoleEvent>(
    start: Partial<Run>,
    flush: () => Promise<void>,
    open: () => AsyncIterable<E | QueueEvent>,
    end: (event: Exclude<E, { event: "output" }>) => void,
  ) {
    this.stopping = false;
    this.set({ position: 0, error: null, stopped: false, taken: false, alone: null, tests: null, ...start, running: true, count: this.run.count + 1 });
    let ended = false;
    try {
      await flush();
      if (this.stopping) return this.set({ stopped: true });
      for await (const event of open()) {
        if (event.event === "output") this.print(event.data.text);
        else if (event.event === "queued") this.set({ position: event.data.position });
        else if (event.event === "stopped") {
          ended = true;
          this.set({ stopped: true });
        } else if (event.event === "result" || event.event === "error") {
          ended = true;
          end(event as Exclude<E, { event: "output" }>);
        }
      }
      // The server went in the middle of it.
      if (!ended) throw failure({ code: "failed" });
    } catch (error) {
      this.set({ error: (error as Error).message, taken: (error as ApiError).status === 409 });
    } finally {
      this.set({ running: false, position: 0 });
    }
  }

  /** `ask` tells the server, which may not have the run yet. */
  async stop(ask: () => Promise<void>) {
    this.stopping = true;
    await ask();
    if (this.run.taken) this.set({ taken: false, error: null, stopped: true });
  }
}

/** Runs every test, or only `test`. */
export async function runTests(runner: Runner, id: string, flush: () => Promise<void>, test?: TestId) {
  if (runner.get().running) return;
  await runner.follow({ log: "", alone: test ?? null }, flush, () => api.runTests(id, test), (event) => {
    if (event.event === "result") {
      queryClient.setQueryData(keys.lastTests(id), event.data);
      runner.set({ tests: event.data });
    } else {
      const { message, output } = event.data;
      runner.set({ error: message, ...(output && { log: output }) });
    }
  });
  void queryClient.invalidateQueries({ queryKey: keys.exercise(id), exact: true });
}

/** Runs one command. The terminal keeps those before it, until `clear`. */
export async function runCommand(runner: Runner, id: string, flush: () => Promise<void>, command: string) {
  const { log, running } = runner.get();
  if (running) return;
  if (command === "clear") return runner.set({ log: "" });
  await runner.follow({ log: `${log}$ ${command}\n` }, flush, () => api.runCommand(id, command), (event) => {
    if (event.event === "error") runner.set({ error: event.data.message });
    else runner.line(event.data.exitCode ? `[exit ${event.data.exitCode}]` : "");
  });
  const { error, stopped } = runner.get();
  if (error || stopped) runner.line(error ?? "^C");
  // It may have written, moved or deleted any file.
  void queryClient.invalidateQueries({ queryKey: keys.exercise(id) });
}

interface Runners {
  tests: Runner;
  terminal: Runner;
}

/** An exercise's, for as long as the window lives and the same student is in it: with the server's answers. */
function runnersOf(id: string) {
  const key = ["runs", id];
  queryClient.setQueryDefaults(["runs"], { gcTime: Infinity });
  return queryClient.getQueryData<Runners>(key) ?? queryClient.setQueryData<Runners>(key, { tests: new Runner(), terminal: new Runner() })!;
}

export function useRunner(id: string, which: keyof Runners): [Run, Runner] {
  const [runner] = useState(() => runnersOf(id)[which]);
  return [useSyncExternalStore(runner.subscribe, runner.get), runner];
}
