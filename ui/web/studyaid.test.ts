// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, expect, test, vi } from "vitest";
import { webPlatform } from "./studyaid";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

const session = { token: async () => "a token", person: () => "ana", signOut: async () => {} };

test("a copy of all they have is a file of this browser's, and once it is deleted nothing unsent is left here, with no computer either", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
  const asked: [string, unknown, unknown][] = [];
  const answers = [new TypeError("no network"), new Response("all of it"), new Response(null, { status: 204 })];
  vi.stubGlobal("fetch", async (path: string, { method, body, headers }: RequestInit) => {
    asked.push([`${method} ${path}`, body, (headers as Record<string, string>).authorization]);
    const answer = answers.shift()!;
    if (answer instanceof Error) throw answer;
    return answer;
  });
  URL.createObjectURL = () => "blob:copy";
  URL.revokeObjectURL = vi.fn();
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(`${this.download} ${this.href}`);
  });

  const { data, saving, recordings } = webPlatform(session);
  await saving.edit({ exerciseId: "loops", path: "work.json", content: "mine", version: null });
  await expect(saving.flush("loops")).rejects.toEqual({ code: "unreachable" });
  expect(await saving.unsaved()).toHaveLength(1);
  await recordings.keep({ id: "20270101-100000-abcdef", place: "note", language: "es", dictation: true, blocks: 1, seconds: 2 }, new Uint8Array(44));

  expect(await data.copy()).toBe(true);
  expect(saved).toEqual(["studyaid.tar.gz blob:copy"]);
  await data.remove("Ana");
  expect(asked.slice(1)).toEqual([
    ["GET /api/account/export", undefined, "Bearer a token"],
    ["POST /api/account/delete", JSON.stringify({ confirm: "Ana" }), "Bearer a token"],
  ]);
  expect(await saving.unsaved()).toEqual([]);
  expect(await recordings.all()).toEqual([]);
  expect(Object.values(localStorage).join()).not.toContain("mine");
});
