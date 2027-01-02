// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { expect, test } from "vitest";
import type { Recording } from "../studyaid/platform";
import { url } from "../studyaid/data/server";
import { webRecordings } from "./recordings";

const said = (id: string, blocks: number): Recording => ({ id, place: "note", language: "es", dictation: false, blocks, seconds: blocks });

test("what was said stays in this browser, for who said it alone, until the server has each block", async () => {
  let online = false;
  const sent: number[] = [];
  const put = async (_to: unknown, file: Uint8Array) => {
    if (!online) throw { code: "unreachable" };
    sent.push(file[0]);
  };
  const ana = webRecordings(put, "ana");
  await ana.keep(said("20270102-080000-aaaaaa", 1), new Uint8Array([1]));
  await ana.keep(said("20270102-080000-aaaaaa", 2), new Uint8Array([2]));
  await ana.keep(said("20270101-080000-bbbbbb", 1), new Uint8Array([3]));
  await expect(ana.send("20270102-080000-aaaaaa", 0, url`/0`)).rejects.toEqual({ code: "unreachable" });

  // The page closed and opens again, and another person's sees nothing of it.
  const again = webRecordings(put, "ana");
  expect((await again.all()).map(({ id, blocks }) => [id, blocks])).toEqual([["20270101-080000-bbbbbb", 1], ["20270102-080000-aaaaaa", 2]]);
  expect(await webRecordings(put, "an").all()).toEqual([]);
  online = true;
  for (const block of [0, 1, 1]) await again.send("20270102-080000-aaaaaa", block, url`/${block}`);
  // Sent once: what is not here is there already.
  expect(sent).toEqual([1, 2]);
  await again.forget("20270102-080000-aaaaaa");
  expect((await again.all()).map(({ id }) => id)).toEqual(["20270101-080000-bbbbbb"]);
});
