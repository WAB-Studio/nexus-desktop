// A platform of the web's kind for a test of the screens: no computer itself, over a server that the test answers for.
import { act } from "@testing-library/react";
import type { Status } from "studyaid-client/api";
import type { NewsEvent } from "studyaid-client/news";
import { start, type Method, type Platform } from "../studyaid/platform";

export type Computer = Status["computer"];
export const TORRE: NonNullable<Computer> = { name: "Torre", awaySince: null, claude: null };

/** `answer`: what the server says to anything but its status; what it is sent is in `sent`. */
export function fakeWeb(answer: (path: string, method: Method) => unknown) {
  const fake = { computer: TORRE as Computer, limitUntil: null as string | null, sent: [] as string[], held: true };
  let tell = (_news: NewsEvent) => {};
  const platform: Pick<Platform, "server" | "saving" | "openLink" | "hold"> = {
    server: {
      async request(method, { path }, _body, { always } = {}) {
        if (method !== "GET" && fake.held && !always) throw { code: "held" };
        if (method !== "GET") fake.sent.push(`${method} ${path}`);
        if (path === "/api/status") return { language: "en", computer: fake.computer, limitUntil: fake.limitUntil } as never;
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
    openLink() {},
    hold: (on) => void (fake.held = on),
  };
  start(platform as Platform);
  return Object.assign(fake, {
    /** The computer, as the news tell it. */
    now: (computer: Computer, limitUntil: string | null = null) => {
      Object.assign(fake, { computer, limitUntil });
      return act(async () => tell({ event: "computer_changed", data: {} }));
    },
  });
}
