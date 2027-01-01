// studyAid's module: the only door to `commands/studyaid.rs` and `commands/studyaid_flows.rs`. What travels is typed by
// studyAid's own package (vendor/); only the envelopes mirror Rust.
import { Channel, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { FlowArgs, FlowEvent, FlowName, FlowValue } from "studyaid-client/flows";
import type { NewsEvent } from "studyaid-client/news";
import i18n from "../studyaid/i18n";
import { errorCode } from "./errors";
import { invoke } from "./invoke";

/** A failed call. `message` is what the student reads (the server's own words come in their language) and is never
 * logged; `status` only when the server refused it. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Mirrors `StudyAidError`: `detail` only with `refused`, the server's answer. */
export interface Failure {
  code: string;
  detail?: { status: number; message: string };
}

export function failure(error: unknown): ApiError {
  const code = errorCode(error);
  const { detail } = error as Failure;
  if (code === "refused" && detail) return new ApiError(code, detail.message, detail.status);
  return new ApiError(code, i18n.t([`studyaid.view.link.${code}.title`, "studyaid.view.link.failed.title"]));
}

export const call = <T>(command: string, args: Record<string, unknown>, journey?: { name: string; quiet?: boolean }) =>
  invoke<T>(command, args, undefined, journey).catch((error) => {
    throw failure(error);
  });

/** An address of the server's API, and its shape without what the student has in it, for the journey. */
export interface Url {
  path: string;
  shape: string;
}

/** url`/api/exercises/${id}/tutor`: each value is encoded; a list is a path of its own (a file's). */
export function url(parts: TemplateStringsArray, ...values: (string | number | string[])[]): Url {
  const encoded = values.map((value) => [value].flat().map(encodeURIComponent).join("/"));
  return { path: String.raw({ raw: parts }, ...encoded), shape: parts.join(":") };
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** `null` where the server answers nothing. `quiet`: sent over and over, only its failure is in the journey. */
export const request = <T>(method: Method, { path, shape }: Url, body?: unknown, quiet = false) =>
  call<T>("studyaid_request", { request: { method, path, body } }, { name: `${method} ${shape}`, quiet });

/** All the student has in studyAid, in a file where they choose; `false` if they closed that dialog. */
export const exportData = () => call<boolean>("studyaid_export", {});

/** Writes their postcard, a PNG in base64, where they choose; `false` if they closed that dialog. */
export const savePostcard = (png: string) => invoke<boolean>("studyaid_save_postcard", { png });

/** Deletes all of it, there and here. `confirm`: what the server asks them to write (`AccountInfo`). */
export const deleteData = (confirm: string) => call<void>("studyaid_delete_data", { confirm });

/** This version of Nexus, until what is new in studyAid in it is closed. */
export const whatsNew = () => invoke<{ now: string; closed: string | null }>("studyaid_whats_new");

export const closeWhatsNew = () => invoke<void>("studyaid_close_whats_new");

type StreamMessage<E> = ({ kind: "event" } & E) | { kind: "end" } | ({ kind: "failed" } & Failure);

/** Posts and yields the events of the answer. It stops when the loop is left or `signal` aborts; a refusal is thrown
 * before the first event. */
export async function* stream<E extends { event: string; data: unknown }>(
  { path, shape }: Url,
  body: unknown,
  signal?: AbortSignal,
): AsyncGenerator<E> {
  const id = crypto.randomUUID();
  const waiting: StreamMessage<E>[] = [];
  let wake = () => {};
  const take = (message: StreamMessage<E>) => {
    waiting.push(message);
    wake();
  };
  const onAbort = () => take({ kind: "end" });
  signal?.addEventListener("abort", onAbort);
  try {
    const request = { method: "POST", path, body };
    await call("studyaid_stream", { id, request, onEvent: new Channel(take) }, { name: `POST ${shape}` });
    for (;;) {
      const message = waiting.shift();
      if (!message) await new Promise<void>((resolve) => (wake = resolve));
      else if (message.kind === "end") return;
      else if (message.kind === "failed") throw failure(message);
      else yield message;
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    invoke<void>("studyaid_stop_stream", { id }).catch(() => {});
  }
}

/** The address of a sound or an image of the server for `<audio>` and `<img>`, which the core fetches. */
export const mediaUrl = ({ path }: Url) => soundUrl(path);
/** The same for a sound of this PC, by the path the core gave it (studyaidVoice.ts). */
export const soundUrl = (path: string) => convertFileSrc("", "studyaid-media") + path.slice(1);

/** A flow running in the core, which outlives the view and the window. Mirrors `FlowInfo`. */
export interface FlowInfo<F extends FlowName = FlowName> {
  id: string;
  flow: F;
  args: FlowArgs<F>;
  /** Started by the core, not by the student. */
  background: boolean;
  startedMs: number;
}

export type FlowMessage<F extends FlowName> =
  /** `atMs`: when it was said, also for one heard again. */
  | ({ kind: "event"; atMs: number } & FlowEvent<F>)
  | { kind: "done"; value: FlowValue<F> }
  | ({ kind: "failed" } & Failure);

type OnFlow<F extends FlowName> = (message: FlowMessage<F>) => void;

/** Resolves once the server took it; a refusal rejects. */
export const runFlow = <F extends FlowName>(flow: F, args: FlowArgs<F>, onMessage: OnFlow<F>) =>
  call<FlowInfo<F>>("studyaid_run_flow", { flow, args, onEvent: new Channel(onMessage) }, { name: `flow ${flow}` });

/** Everything the flow said so far, then what it says; rejects when it is no longer running. */
export const watchFlow = <F extends FlowName>(id: string, onMessage: OnFlow<F>) =>
  call<void>("studyaid_watch_flow", { id, onEvent: new Channel(onMessage) });

export const stopFlow = (id: string) => call<void>("studyaid_stop_flow", { id });

export const runningFlows = () => invoke<FlowInfo[]>("studyaid_flows");

export const onFlowsChanged = (handler: (flows: FlowInfo[]) => void) =>
  listen<FlowInfo[]>("studyaid-flows-changed", (event) => handler(event.payload));

/** Until when (ms) their Claude plan is at its limit, and the work waits for it: never because Claude is signed out or
 * there is no connection. */
export const usageLimit = () => invoke<number | null>("studyaid_usage_limit");

export const onUsageLimit = (handler: (until: number | null) => void) =>
  listen<number | null>("studyaid-usage-limit", (event) => handler(event.payload));

/** The error a flow ended with. */
export const flowError = (message: { kind: "failed" } & Failure) => failure(message);

/** The value of the flow that `open` starts or finds. */
const valueOf = <F extends FlowName>(open: (onMessage: OnFlow<F>) => Promise<unknown>) =>
  new Promise<FlowValue<F>>((resolve, reject) => {
    open((message) => {
      if (message.kind === "done") resolve(message.value);
      else if (message.kind === "failed") reject(failure(message));
    }).catch(reject);
  });

/** Runs a flow for its value, for one whose answer is all that matters (a word looked up). */
export const flowValue = <F extends FlowName>(flow: F, args: FlowArgs<F>) => valueOf<F>((take) => runFlow(flow, args, take));

/** The value of one that runs already. */
export const watchedValue = <F extends FlowName>(id: string) => valueOf<F>((take) => watchFlow(id, take));

/** Whether the server is there. `code`, a `StudyAidError`'s: why not; without it, the core is still trying. `news`: false
 * while it answers and only its news do not come. */
export interface Link {
  state: "up" | "down";
  news?: boolean;
  code?: string;
}

export const studyAidLink = () => invoke<Link>("studyaid_link");

/** Tries now instead of waiting for the core's next try, and answers how it went. */
export const reconnect = () => invoke<Link>("studyaid_reconnect");

export const onLink = (handler: (link: Link) => void) => listen<Link>("studyaid-link", (event) => handler(event.payload));

export const onNews = (handler: (news: NewsEvent) => void) =>
  listen<NewsEvent>("studyaid-news", (event) => handler(event.payload));
