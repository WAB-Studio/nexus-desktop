// studyAid on this PC: its platform (`ui/studyaid/platform.ts`), which is the core. What travels is typed by studyAid's own
// package (vendor/); only the envelopes mirror Rust (`commands/studyaid.rs`).
import { Channel, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { NewsEvent } from "studyaid-client/news";
import { openSettings } from "../settings/sections";
import type { Failure, Link, Manner, Platform, Server, Url } from "../studyaid/platform";
import { invoke } from "./invoke";
import { openLink } from "./links";
import { tellBreak } from "./studyaidRest";
import { saving } from "./studyaidSaves";

type StreamMessage<E> = ({ kind: "event" } & E) | { kind: "end" } | ({ kind: "failed" } & Failure);

/** The address of a sound of this PC, by the path the core gave it (studyaidVoice.ts). */
export const soundUrl = (path: string) => convertFileSrc("", "studyaid-media") + path.slice(1);

const server: Server = {
  request: (method, { path, shape }, body, { quiet = false } = {}) =>
    invoke("studyaid_request", { request: { method, path, body } }, undefined, { name: `${method} ${shape}`, quiet }),
  async *stream<E extends { event: string; data: unknown }>({ path, shape }: Url, body: unknown, { signal }: Manner & { signal?: AbortSignal }): AsyncGenerator<E> {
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
      await invoke("studyaid_stream", { id, request, onEvent: new Channel(take) }, undefined, { name: `POST ${shape}` });
      for (;;) {
        const message = waiting.shift();
        if (!message) await new Promise<void>((resolve) => (wake = resolve));
        else if (message.kind === "end") return;
        else if (message.kind === "failed") throw message;
        else yield message;
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
      invoke<void>("studyaid_stop_stream", { id }).catch(() => {});
    }
  },
  // The core fetches it when it is asked for.
  media: async ({ path }) => soundUrl(path),
  link: () => invoke<Link>("studyaid_link"),
  reconnect: () => invoke<Link>("studyaid_reconnect"),
  onLink: (handler) => listen<Link>("studyaid-link", (event) => handler(event.payload)),
  onNews: (handler) => listen<NewsEvent>("studyaid-news", (event) => handler(event.payload)),
};

export const core = {
  server,
  saving,
  openLink: (url) => void openLink(url).catch(() => {}),
  openSettings,
  onBreak: tellBreak,
} satisfies Platform;

/** All the student has in studyAid, in a file where they choose; `false` if they closed that dialog. */
export const exportData = () => invoke<boolean>("studyaid_export", {});

/** Deletes all of it, there and here. `confirm`: what the server asks them to write (`AccountInfo`). */
export const deleteData = (confirm: string) => invoke<void>("studyaid_delete_data", { confirm });
