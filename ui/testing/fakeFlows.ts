// studyAid's flows for a test's fake core: the ones the screens start, follow and stop, and what each says.
import { act, waitFor } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import type { FlowInfo } from "studyaid-client/flow";

interface Asked {
  flow: string;
  args: any;
}

export function fakeFlows(...running: Partial<FlowInfo>[]) {
  const followed: { id: string; stream: string; channel: Channel<unknown>; left?: boolean }[] = [];
  /** The last one a screen follows now. */
  const last = () =>
    waitFor(() => {
      const one = followed.findLast(({ left }) => !left);
      if (!one) throw new Error("no flow is followed");
      return one;
    });
  const fake = {
    running: running.map((info) => ({ startedAt: 0, background: false, unanswered: false, ...info }) as FlowInfo),
    /** What the screens started. */
    sent: [] as Asked[],
    /** The ones they follow, by their id, in the order they asked. */
    followed: () => followed.map(({ id }) => id),
    /** Turns down the next ones. */
    refuse: null as object | null,
    /** What the core answers, or undefined for what is not about them. */
    answer(command: string, args: unknown) {
      const { id: stream, request, onEvent } = args as { id: string; request?: { method: string; path: string; body: Asked }; onEvent: Channel<unknown> };
      const id = /^\/api\/flows\/(.+)\/events$/.exec(request?.path ?? "")?.[1];
      if (command === "studyaid_stream" && id) return followed.push({ id, stream, channel: onEvent }), null;
      if (command === "studyaid_stop_stream") for (const one of followed) one.left ||= one.stream === stream;
      if (command !== "studyaid_request" || request?.path !== "/api/flows") return undefined;
      if (request.method === "GET") return fake.running;
      if (fake.refuse) throw fake.refuse;
      const { flow, args: given } = request.body;
      fake.sent.push({ flow, args: given });
      const info = { id: `f${fake.sent.length}`, flow, args: given, background: false, startedAt: Date.now(), unanswered: false } as FlowInfo;
      fake.running = [...fake.running, info];
      return info;
    },
    /** The last one followed says something. */
    async say(event: string, data: unknown) {
      const { channel } = await last();
      await act(async () => channel.onmessage({ kind: "event", event: "said", data: { seq: 1, at: Date.now(), event, data } }));
    },
    /** The ones that run are these from now on, as the news tell. */
    run: (flows: FlowInfo[]) => {
      fake.running = flows;
      return act(() => emit("studyaid-news", { event: "flows_changed", data: { flows } }));
    },
    /** The last one followed ends: with its value, or cut or failed. */
    async end(how: { value: unknown } | { status: number; message: string }) {
      const { id, channel } = await last();
      fake.running = fake.running.filter((flow) => flow.id !== id);
      await act(async () => channel.onmessage({ kind: "event", event: "value" in how ? "ended" : "failed", data: how }));
      await fake.run(fake.running);
    },
  };
  return fake;
}
