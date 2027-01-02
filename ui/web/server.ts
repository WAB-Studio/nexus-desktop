// studyAid's server, from a page: what the core does for Nexus (`src-tauri/src/adapters/studyaid`), with `fetch` and the
// same names for what fails. The page and the API are one origin.
import { EventSourceParserStream } from "eventsource-parser/stream";
import type { NewsEvent } from "studyaid-client/news";
import { CLIENT_HEADER, CONTRACT_VERSION, type ErrorAnswer } from "studyaid-client/protocol";
import type { FileConflict } from "studyaid-client/work-files";
import type { Failure, Method, Server, Url } from "../studyaid/platform";
import { webNews } from "./news";
import { loadNewVersion } from "./reload";
import type { Session } from "./session";

/** A whole answer; what is sent is given longer, for a connection of 100 kB a second. */
const WHOLE_MS = 60_000;
/** One that waits for a computer. */
const HELD_MS = 10 * 60_000;
const SLOW_BYTES_A_MS = 100;
const within = (size: number, ms = WHOLE_MS) => AbortSignal.timeout(ms + Math.ceil(size / SLOW_BYTES_A_MS));
/** A copy of all the student has: their recordings too. */
const COPY_MS = 15 * 60_000;
/** The server says `ping` every 15 s: past this the connection is dead though no error came. */
const SILENCE_MS = 60_000;
/** The sounds and images that stay to be played or drawn again: of the ones before, the page lets go. */
const MEDIA_KEPT = 24;

const fail = (code: string): never => {
  throw { code } satisfies Failure;
};
const lost = () => fail("unreachable");

/** `current`, of a file that could not be saved: as the server has it. */
export type Refusal = Failure & Partial<Pick<FileConflict, "current">>;

/** What a status that is not a success means. The server's errors are for the student. */
async function refusal(response: Response): Promise<Refusal> {
  const { status } = response;
  const answer = (await response.json().catch(() => null)) as (ErrorAnswer & Pick<Refusal, "current">) | null;
  if (status === 401) return { code: "sign_in_required" };
  if (answer?.code === "not_invited") return { code: "not_allowed" };
  if (answer?.code === "not_joined") return { code: "not_joined" };
  if (status === 426) {
    // This page is older than the server.
    loadNewVersion();
    return { code: "updating" };
  }
  if (status >= 502 && status <= 504) return { code: "restarting" };
  const told = status < 500 || status === 507;
  if (!answer?.error || !told) return { code: "failed" };
  return { code: "refused", detail: { status, message: answer.error }, current: answer.current };
}

export function webServer({ token }: Session) {
  let held = true;

  /** Its answer once it was accepted. After a 401 the session is renewed and it is sent once more. */
  async function open(method: Method, path: string, body: string | Uint8Array<ArrayBuffer> | undefined, signal: AbortSignal): Promise<Response> {
    const ask = (token: string) =>
      fetch(path, {
        method,
        body,
        signal,
        // One could lead the token to another address.
        redirect: "error",
        headers: {
          authorization: `Bearer ${token}`,
          [CLIENT_HEADER]: String(CONTRACT_VERSION),
          ...(typeof body === "string" && { "content-type": "application/json" }),
        },
      }).catch(lost);
    const first = await token();
    let response = await ask(first);
    if (response.status === 401) response = await ask(await token(first));
    if (!response.ok) throw await refusal(response);
    return response;
  }

  /** `onHeard`: also at its pings, which are no event. */
  async function* events<E>(method: Method, path: string, body?: string, { signal, onHeard }: { signal?: AbortSignal; onHeard?: () => void } = {}): AsyncGenerator<E> {
    const leave = new AbortController();
    const stop = () => leave.abort();
    let silence = setTimeout(stop, SILENCE_MS);
    signal?.addEventListener("abort", stop);
    if (signal?.aborted) stop();
    try {
      const response = await open(method, path, body, leave.signal);
      const reader = response.body!.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read().catch(lost);
        if (done) return;
        clearTimeout(silence);
        silence = setTimeout(stop, SILENCE_MS);
        onHeard?.();
        if (value.event !== "ping") yield { event: value.event, data: JSON.parse(value.data) } as E;
      }
    } catch (error) {
      if (!signal?.aborted) throw error;
    } finally {
      clearTimeout(silence);
      signal?.removeEventListener("abort", stop);
      stop();
    }
  }

  const request: Server["request"] = async (method, { path }, body, { always, held: waits } = {}) => {
    if (held && method !== "GET" && !always) fail("held");
    const text = body === undefined ? undefined : JSON.stringify(body);
    const limit = within(text?.length ?? 0, waits ? HELD_MS : WHOLE_MS);
    const answer = await (await open(method, path, text, limit)).text().catch(lost);
    try {
      return answer ? JSON.parse(answer) : null;
    } catch {
      // Not the server's: a hotel's sign-in page.
      return fail("failed");
    }
  };

  const news = webNews({
    listen: (signal, onHeard) => events<NewsEvent>("GET", "/api/notifications", undefined, { signal, onHeard }),
    ask: () => request("GET", { path: "/api/notifications/recent", shape: "" }),
  });

  /** An address of the page's own for what the server sends: `<audio>`, `<img>` and a download send no token. */
  const fetched = async (path: string, limit: number) => {
    const response = await open("GET", path, undefined, AbortSignal.timeout(limit));
    return URL.createObjectURL(await response.blob().catch(lost));
  };

  const shown: string[] = [];
  return {
    hold: (on: boolean) => void (held = on),
    /** A file, also while it is held: it asks no computer for anything. */
    put: ({ path }: Url, file: Uint8Array<ArrayBuffer>) => open("PUT", path, file, within(file.length)),
    copy: () => fetched("/api/account/export", COPY_MS),
    server: {
      ...news,
      request,
      async *stream({ path }, body, { signal, always }) {
        if (held && !always) fail("held");
        yield* events("POST", path, JSON.stringify(body), { signal });
      },
      async media({ path }) {
        const src = await fetched(path, WHOLE_MS);
        if (shown.push(src) > MEDIA_KEPT) URL.revokeObjectURL(shown.shift()!);
        return src;
      },
    } satisfies Server as Server,
  };
}
