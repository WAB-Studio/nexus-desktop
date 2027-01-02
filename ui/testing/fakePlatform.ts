// A platform of the web's kind for a test of the screens: no computer itself, over a server that the test answers for.
import { act } from "@testing-library/react";
import type { Status } from "studyaid-client/api";
import type { NewsEvent } from "studyaid-client/news";
import { RECORDING_RATE } from "studyaid-client/recordings";
import { start, type Method, type Platform, type Recording } from "../studyaid/platform";

export type Computer = Status["computer"];
export const TORRE: NonNullable<Computer> = { name: "Torre", awaySince: null, claude: null };

/** `answer`: what the server says to anything but its status; what it is sent is in `sent`, and what is said aloud and it
 * does not have, in `kept` and `blocks`. */
export function fakeWeb(answer: (path: string, method: Method) => unknown) {
  const fake = { computer: TORRE as Computer, limitUntil: null as string | null, sent: [] as string[], held: true };
  const kept = new Map<string, Recording>();
  const blocks = new Set<string>();
  let hear = (_samples: Int16Array) => {};
  let tell = (_news: NewsEvent) => {};
  const platform: Pick<Platform, "server" | "saving" | "microphone" | "recordings" | "hold"> = {
    server: {
      async request(method, { path }, _body, { always } = {}) {
        if (method !== "GET" && fake.held && !always) throw { code: "held" };
        if (method !== "GET") fake.sent.push(`${method} ${path}`);
        if (path === "/api/status") return { language: "en", computer: fake.computer, limitUntil: fake.limitUntil, can: { qwen: "card", piper: [], hears: true } } as never;
        return answer(path, method) as never;
      },
      async *stream() {},
      media: async ({ path }) => path,
      link: async () => ({ state: "up" }),
      reconnect: async () => ({ state: "up" }),
      onLink: async () => () => {},
      onNews: async (handler) => ((tell = handler), () => {}),
    },
    saving: { unsaved: async () => [], onUnsaved: async () => () => {} } as unknown as Platform["saving"],
    microphone: { open: async (take) => ((hear = take), async () => void (hear = () => {})) },
    recordings: {
      all: async () => [...kept.values()],
      async keep(recording, last) {
        kept.set(recording.id, recording);
        if (last) blocks.add(`${recording.id}/${recording.blocks - 1}`);
      },
      async send(id, block, { path }) {
        if (!blocks.has(`${id}/${block}`)) return;
        await answer(path, "PUT");
        fake.sent.push(`PUT ${path}`);
        blocks.delete(`${id}/${block}`);
      },
      forget: async (id) => void kept.delete(id),
    },
    hold: (on) => void (fake.held = on),
  };
  start(platform as Platform);
  return Object.assign(fake, {
    kept,
    blocks,
    /** So many seconds of it, five syllables in each, or of silence. */
    say: (seconds: number, loud = true) => {
      const volume = (at: number) => (!loud ? 20 : ((at / RECORDING_RATE) * 5) % 1 < 0.6 ? 8_000 : 800);
      return act(async () => hear(Int16Array.from({ length: seconds * RECORDING_RATE }, (_, at) => volume(at) * Math.sin(at / 9))));
    },
    news: (news: NewsEvent) => act(async () => tell(news)),
    /** The computer, as the news tell it. */
    now: (computer: Computer, limitUntil: string | null = null) => {
      Object.assign(fake, { computer, limitUntil });
      return act(async () => tell({ event: "computer_changed", data: {} }));
    },
  });
}
