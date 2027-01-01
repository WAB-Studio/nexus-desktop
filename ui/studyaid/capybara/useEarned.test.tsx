// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { Course, Curriculum, CurriculumProgress, TopicProgress } from "studyaid-client/api";
import { forgetKept } from "../../common/kept";
import { coursesDone, topicsMastered } from "../lib/earned";
import { useClosedHere, useEarned, useEarnedElsewhere } from "./useEarned";

let flows: object[] = [];
vi.mock("../data/live", () => ({ useRunningFlows: () => flows }));
let read: CurriculumProgress;
vi.mock("../curriculum/useCurriculum", () => ({ useCurriculum: () => ({ data: DATA }), useCurriculumProgress: () => ({ data: read }) }));
beforeEach(() => forgetKept());

const topic = (id: string) => ({ id, name: id, description: "", key_points: [], depth: 1, requires: [], related: [], source_ref: "", retired: false }) as Course["units"][0]["topics"][0];
const DATA = {
  tracks: [],
  courses: [{ track: "sql", level: 1, outline: [], after: [], alongside: [], units: ["u1", "u2"].map((id) => ({ id, name: id, goal: "", topics: [topic(`${id}-a`), topic(`${id}-b`)] })) }],
} as unknown as Curriculum;
const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
/** A topic done by the exercise `by`, or `placed` by a diagnostic. */
const done = (by: string, days = 0, placed = false) =>
  ({ done: true, placed, phase: placed ? "placed" : "mastered", exercises: 1, worked: [{ id: "next", date: ago(-1), result: "open" }, { id: by, date: ago(days), result: "met" }] }) as unknown as TopicProgress;
const progress = (topics: Record<string, TopicProgress>) => ({ topics, courses: {}, tracks: {} }) as CurriculumProgress;

const close = (exerciseId: string) => {
  flows = [{ flow: "close", args: { exerciseId } }];
  renderHook(useClosedHere).unmount();
  flows = [];
};
/** What is news as a screen opens with this progress. */
const news = (topics: Record<string, TopicProgress>) => {
  const earned = topicsMastered(DATA, progress(topics));
  const { result, unmount } = renderHook(() => useEarned("topics", earned));
  const first = result.current;
  unmount();
  return first;
};

test("a topic is news once, if the exercise that ended it was closed on this PC, lately", () => {
  const before = { "u1-a": done("one", 30) };
  const after = { ...before, "u1-b": done("two") };
  expect(news(before)).toEqual([]);
  close("two");
  expect(news(after)).toEqual(["u1-b"]);
  expect(news(after)).toEqual([]);
  // Another, on another PC; and, closed here, seen too late.
  const both = { ...after, "u2-a": done("one", 30) };
  expect(news({ ...both, "u2-b": done("three") })).toEqual([]);
  forgetKept();
  expect(news(both)).toEqual([]);
  close("three");
  expect(news({ ...both, "u2-b": done("three", 5) })).toEqual([]);
});

test("what another PC earned is not news here after an exercise closed here on the same topic", () => {
  const topics = { "u1-a": done("theirs", 30) };
  news(topics);
  const both = { ...topics, "u1-b": done("theirs") };
  read = progress(both);
  renderHook(useEarnedElsewhere).unmount();
  close("mine");
  expect(news({ ...topics, "u1-b": done("mine") })).toEqual([]);
});

test("the first time on a PC nothing is news, and what a diagnostic placed is not earned", () => {
  close("two");
  const all = { "u1-a": done("one"), "u1-b": done("two"), "u2-a": done("one"), "u2-b": done("two") };
  expect(news(all)).toEqual([]);
  expect(coursesDone(DATA, progress(all)).map(({ id }) => id)).toEqual(["sql/1"]);
  const placed = progress({ ...all, "u2-b": done("two", 0, true) });
  expect(coursesDone(DATA, placed)).toEqual([]);
  expect(topicsMastered(DATA, placed).map(({ id }) => id).sort()).toEqual(["u1-a", "u1-b", "u2-a"]);
});
