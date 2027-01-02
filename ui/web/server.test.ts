// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { url } from "../studyaid/data/server";
import { webServer } from "./server";

afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** The server, which answers these in turn, and the page that asks it. */
function open(...answers: (Response | Error)[]) {
  const asked: { path: string; token: string | null; client: string | null }[] = [];
  vi.stubGlobal("fetch", async (path: string, { headers }: RequestInit) => {
    const sent = new Headers(headers);
    asked.push({ path, token: sent.get("authorization"), client: sent.get("x-studyaid-client") });
    const answer = answers.shift()!;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const tokens = ["old", "new"];
  const web = webServer({ token: async (rejected) => (rejected ? tokens[1] : tokens[0]), person: () => "ana" });
  return { ...web, asked };
}

test("a token no longer taken is renewed once; a second refusal asks to sign in", async () => {
  const { server, asked } = open(json(401, {}), json(200, { a: 1 }), json(401, {}), json(401, {}));
  expect(await server.request("GET", url`/api/status`)).toEqual({ a: 1 });
  expect(asked.map(({ token }) => token)).toEqual(["Bearer old", "Bearer new"]);
  expect(Number(asked[0].client)).toBeGreaterThan(0);
  await expect(server.request("GET", url`/api/status`)).rejects.toEqual({ code: "sign_in_required" });
});

test("without a computer nothing that changes something leaves the page, but for what goes always", async () => {
  const { server, hold, asked } = open(json(200, []), new Response(null, { status: 204 }), json(200, null));
  await expect(server.request("POST", url`/api/cards/a/review`, {})).rejects.toEqual({ code: "held" });
  expect(await server.request("GET", url`/api/cards/due`)).toEqual([]);
  expect(await server.request("POST", url`/api/log`, {}, { always: true })).toBeNull();
  hold(false);
  await server.request("POST", url`/api/cards/a/review`, {});
  expect(asked.map(({ path }) => path)).toEqual(["/api/cards/due", "/api/log", "/api/cards/a/review"]);
});

test("each failure has the name Nexus's core gives it, and the server's words come only with a refusal", async () => {
  // Reloaded a moment ago: an older page says that it is being updated.
  sessionStorage.setItem("nexus.reloaded", String(Date.now()));
  const told = { error: "No room left" };
  const { server } = open(new TypeError("no network"), json(502, {}), json(403, { ...told, code: "not_invited" }), json(426, told), json(413, told), json(500, told));
  const ask = () => server.request("GET", url`/api/status`).catch((error) => error);
  expect([await ask(), await ask(), await ask(), await ask(), await ask(), await ask()]).toEqual([
    { code: "unreachable" },
    { code: "restarting" },
    { code: "not_allowed" },
    { code: "updating" },
    { code: "refused", detail: { status: 413, message: "No room left" } },
    { code: "failed" },
  ]);
});

test("a stream gives its events without the pings, and ends with the server", async () => {
  const { server, hold } = open(new Response('event: ping\ndata: {}\n\nevent: said\ndata: {"seq":1}\n\n'));
  hold(false);
  const events = [];
  for await (const event of server.stream(url`/api/flows/a/events`, { after: 0 }, {})) events.push(event);
  expect(events).toEqual([{ event: "said", data: { seq: 1 } }]);
});
