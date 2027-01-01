import { describe, expect, it } from "vitest";
import type { Course, Curriculum, CurriculumProgress, Topic, TopicProgress } from "studyaid-client/api";
import { layoutMap } from "./programMap";
import { phases, topicCounts, unitEdges, unitLinks, unitStates } from "./roadmap";

const course = (track: string, level: number, after: string[] = [], topics: string[] = []): Course => ({
  track,
  level,
  name: "",
  source: "",
  why: "",
  intro: "",
  units: topics.length ? [{ id: `${track}-u`, name: "", goal: "", topics: topics.map((id) => ({ id }) as Topic) }] : [],
  outline: [],
  after,
  alongside: [],
  archived: false,
  fromZero: false,
});

/** A built course with one topic per unit: `units` maps a unit id to the units its topic requires; `related` to topic ids elsewhere. */
const built = (track: string, units: Record<string, string[]>, related: Record<string, string[]> = {}, after: string[] = []): Course => ({
  ...course(track, 1, after),
  units: Object.entries(units).map(([id, requires]) => ({
    id,
    name: id,
    goal: "",
    topics: [{ id: `${id}-t`, requires: requires.map((r) => `${r}-t`), related: related[id] ?? [] } as Topic],
  })),
});

describe("phases", () => {
  it("layers courses by `after` (course keys and topic ids) and by the previous course of the track", () => {
    const data = {
      tracks: [],
      courses: [course("calc", 1, [], ["calc-chain"]), course("calc", 2), course("ml", 1, ["calc-chain"]), course("ml", 2, ["calc/2"]), course("zh", 1)],
    } as Curriculum;
    expect(Object.fromEntries(phases(data))).toEqual({ "calc/1": 1, "calc/2": 2, "ml/1": 2, "ml/2": 3, "zh/1": 1 });
  });

  it("ignores unknown entries and cuts a cycle", () => {
    const data = { tracks: [], courses: [course("a", 1, ["b/1", "nope"]), course("b", 1, ["a/1"])] } as Curriculum;
    expect([...phases(data).values()].every((p) => p >= 1)).toBe(true);
  });
});

describe("unit graph", () => {
  it("joins units through their topics' `requires`, without the edges implied by others", () => {
    expect(unitEdges(built("ml", { a: [], b: ["a"], c: ["a", "b"], d: ["a", "c", "b"] }))).toEqual([
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
    ]);
  });

  it("links units of other courses: a topic `after` to the first units, `related` once per pair and not over an `after`", () => {
    const ml = built("ml", { prep: [], model: [] }, { model: ["vec-t"] });
    const ops = built("ops", { art: [], serve: ["art"] }, { art: ["prep-t"], serve: ["prep-t", "model-t"] }, ["prep-t"]);
    const math = built("math", { vec: [] }, { vec: ["model-t"] });
    expect(unitLinks({ tracks: [], courses: [ml, ops, math] } as Curriculum)).toEqual([
      { from: "prep", to: "art", kind: "after" },
      { from: "model", to: "vec", kind: "related" },
      { from: "serve", to: "prep", kind: "related" },
      { from: "serve", to: "model", kind: "related" },
    ]);
  });

  it("lays the map out with no line through a unit node but its own ends, and joins a waiting unit node to node", () => {
    const ml = built("ml", { a: [], b: [], p: ["a", "b"], r: ["a", "b"], cl: ["r"], tree: ["cl"], sel: ["tree", "p"], un: ["p"], end: ["sel", "cl"] });
    const ops = built("ops", { art: [], serve: ["art"] }, {}, ["p-t"]);
    const map = layoutMap({ tracks: [{ id: "ml" }, { id: "ops" }], courses: [ml, ops] } as Curriculum);
    const nodes = map.cards.flatMap((k) => k.sub.nodes.map((n) => ({ ...n, x: k.x + n.x, y: k.y + n.y })));
    const lines = [...map.edges.map((e) => e.points), ...map.cards.flatMap((k) => k.sub.edges.map((e) => e.points.map(([x, y]): [number, number] => [k.x + x, k.y + y])))];
    const crosses = lines.some((points) =>
      points.slice(1).some(([x2, y2], i) => {
        const [x1, y1] = points[i]!;
        return nodes.some((r) => Math.max(x1, x2) > r.x && Math.min(x1, x2) < r.x + r.w && Math.max(y1, y2) > r.y && Math.min(y1, y2) < r.y + r.h);
      }),
    );
    const art = map.cards[1]!.sub.nodes[0]!;
    expect(crosses).toBe(false);
    expect(map.edges.find((e) => e.kind === "unit")?.points.at(-1)).toEqual([map.cards[1]!.x + art.x, map.cards[1]!.y + art.y + art.h / 2]);
  });

  it("routes a course link that skips phases along the gaps, not across the cards in between", () => {
    const be = [course("be", 1), course("be", 2), course("be", 3), course("be", 4, ["cs/2"])];
    const map = layoutMap({ tracks: [{ id: "be" }, { id: "cs" }], courses: [...be, course("cs", 1), course("cs", 2)] } as Curriculum);
    const [from, to] = [map.cards.find((k) => k.course.track === "cs" && k.course.level === 2)!, map.cards.find((k) => k.course.level === 4)!];
    const points = map.edges.find((e) => e.kind === "course" && e.points[0]![0] === from.x + from.w && e.points.at(-1)![0] === to.x)!.points;
    const crossed = map.cards.filter((r) =>
      points.slice(1).some(([x2, y2], i) => {
        const [x1, y1] = points[i]!;
        return Math.max(x1, x2) > r.x && Math.min(x1, x2) < r.x + r.w && Math.max(y1, y2) > r.y && Math.min(y1, y2) < r.y + r.h;
      }),
    );
    expect(crossed).toEqual([]);
  });

  it("keeps a link straight when no card of its row lies in the phases it skips", () => {
    const map = layoutMap({ tracks: [{ id: "a" }, { id: "b" }], courses: [course("a", 1), course("a", 2, ["b/2"]), course("b", 1), course("b", 2)] } as Curriculum);
    const into = map.cards.find((k) => k.course.track === "a" && k.course.level === 2)!;
    const link = map.edges.find((e) => e.kind === "course" && e.points.at(-1)![0] === into.x && e.points[0]![1] === into.y + 32)!;
    expect(link.points).toHaveLength(2);
  });

  it("does not draw a course link implied by others", () => {
    const map = layoutMap({ tracks: [{ id: "m" }], courses: [course("m", 1), course("m", 2), course("m", 3, ["m/1"]), course("m", 4, ["m/1", "m/2"])] } as Curriculum);
    expect(map.edges.filter((e) => e.kind === "course")).toHaveLength(3);
  });
});

describe("unit states", () => {
  it("opens a unit when what it needs is done, in its course and the unit of another course it waits for", () => {
    const ml = built("ml", { a: [], b: ["a"], c: ["b"] });
    const ops = built("ops", { art: [] }, {}, ["b-t"]);
    const progress = { topics: { "a-t": { done: true, exercises: 3 }, "b-t": { done: false, exercises: 1 } } } as unknown as CurriculumProgress;
    expect(Object.fromEntries(unitStates({ tracks: [], courses: [ml, ops] } as Curriculum, progress))).toEqual({ a: "done", b: "started", c: "locked", art: "locked" });
  });

  it("a unit the diagnostic placed is placed, not done, and still opens what needs it", () => {
    const ml = built("ml", { a: [], b: ["a"], c: ["b"] });
    // One topic of the unit practiced and one only placed: the unit is placed.
    ml.units[0]!.topics.push({ id: "a-2", requires: [], related: [] } as unknown as Topic);
    const progress = { topics: { "a-t": { done: true, placed: true, exercises: 1 }, "a-2": { done: true, placed: false, exercises: 2 } } } as unknown as CurriculumProgress;
    expect(Object.fromEntries(unitStates({ tracks: [], courses: [ml] } as Curriculum, progress))).toEqual({ a: "placed", b: "open", c: "locked" });
  });
});

describe("topic counts", () => {
  it("counts the practiced topics apart from those the diagnostic placed and those still in practice", () => {
    const topics = ["a", "b", "c", "d"].map((id) => ({ id }));
    const of = (done: boolean, placed: boolean, phase: TopicProgress["phase"]): TopicProgress => ({ done, placed, phase, exercises: 1, reached: 0, worked: [], left: null });
    const p = { a: of(true, false, "mastered"), b: of(true, true, "placed"), c: of(false, false, "in_practice"), d: of(false, false, "not_started") };
    expect(topicCounts(topics, p)).toEqual({ practiced: 1, placed: 1, inPractice: 1, total: 4 });
    expect(topicCounts(topics, undefined)).toEqual({ practiced: 0, placed: 0, inPractice: 0, total: 4 });
  });
});
