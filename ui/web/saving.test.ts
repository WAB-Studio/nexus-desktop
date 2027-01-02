// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Server } from "../studyaid/platform";
import { webFiles } from "./saving";

const FILE = { exerciseId: "loops", path: "work.json" };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

/** A server with one file, which another device may save too. */
function fakeServer() {
  const fake = { content: "one", version: 1, down: false, mute: false, bases: [] as unknown[] };
  const request = (async (method, _address, body) => {
    if (fake.down) throw { code: "unreachable" };
    if (method === "GET") return { content: fake.content, version: `v${fake.version}` };
    const { content, base } = body as { content: string; base: string };
    fake.bases.push(base);
    const now = () => `v${fake.version}`;
    if (base !== now() && content !== fake.content) throw { code: "refused", detail: { status: 409, message: "It changed" }, current: { content: fake.content, version: now() } };
    if (content !== fake.content) Object.assign(fake, { content, version: fake.version + 1 });
    // It has it, and its answer is lost.
    if (fake.mute) throw { code: "unreachable" };
    return { version: now() };
  }) as Server["request"];
  return Object.assign(fake, { request });
}

test("an edit is sent over the server's last version, and the page's own saves are not another text for it", async () => {
  const server = fakeServer();
  const files = webFiles(server.request, "ana");
  const { version } = await files.open(FILE);
  for (const content of ["two", "three"]) {
    await files.edit({ ...FILE, content, version });
    await files.flush("loops");
  }
  expect(server.content).toBe("three");
  expect(server.bases).toEqual(["v1", "v2"]);
  expect(await files.open(FILE)).toEqual({ content: "three", version });
  server.content = "theirs";
  server.version = 9;
  expect(await files.open(FILE)).toEqual({ content: "theirs", version: "v9" });
});

test("what did not get there waits in this browser, for its account alone, and goes with a later page", async () => {
  const server = fakeServer();
  const files = webFiles(server.request, "ana");
  const { version } = await files.open(FILE);
  server.down = true;
  await files.edit({ ...FILE, content: "in bed", version });
  await expect(files.flush("loops")).rejects.toMatchObject({ code: "unreachable" });
  expect(await files.unsaved()).toMatchObject([{ ...FILE, state: "retrying" }]);

  expect(await webFiles(server.request, "leo").unsaved()).toEqual([]);
  server.down = false;
  const later = webFiles(server.request, "ana");
  await later.flush("loops");
  expect(server.content).toBe("in bed");
  expect(await later.unsaved()).toEqual([]);
});

test("a save whose answer was lost is the student's own, also for a later page: writing on is no conflict with it", async () => {
  const server = fakeServer();
  const files = webFiles(server.request, "ana");
  const { version } = await files.open(FILE);
  server.mute = true;
  await files.edit({ ...FILE, content: "half", version });
  await expect(files.flush("loops")).rejects.toMatchObject({ code: "unreachable" });
  Object.assign(server, { mute: false, down: true });
  await files.edit({ ...FILE, content: "half and the rest", version });
  await expect(files.flush("loops")).rejects.toMatchObject({ code: "unreachable" });
  server.down = false;
  const later = webFiles(server.request, "ana");
  await later.flush("loops");
  expect(server.content).toBe("half and the rest");
});

test("a file saved on another device too waits for the student, who keeps theirs or the other", async () => {
  const server = fakeServer();
  const files = webFiles(server.request, "ana");
  const { version } = await files.open(FILE);
  Object.assign(server, { content: "theirs", version: 5 });
  await files.edit({ ...FILE, content: "mine", version });
  await expect(files.flush("loops")).rejects.toBeTruthy();
  expect(await files.unsaved()).toMatchObject([{ state: "conflict" }]);
  expect(await files.conflict(FILE)).toEqual({ mine: "mine", theirs: "theirs" });
  expect(server.content).toBe("theirs");
  expect((await files.resolve(FILE, "mine")).content).toBe("mine");
  expect(server.content).toBe("mine");
  expect(await files.unsaved()).toEqual([]);
});
