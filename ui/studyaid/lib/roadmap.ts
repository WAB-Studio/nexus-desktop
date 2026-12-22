import { courseKey, programs, syllabusPart } from "studyaid-client/programs";
import type { Course, Curriculum, CurriculumProgress } from "studyaid-client/api";

export const isSketch = (c: Course) => c.units.length === 0;
/** The course's title: its name, or the track's name and its number before courses had one. */
export const courseName = (c: Course, data: Curriculum) => c.name || `${data.tracks.find((t) => t.id === c.track)?.name ?? c.track} ${c.level}`;

/**
 * The Roadmap's syllabus view with the course designer open: where every «review», «ask for changes» and
 * proposal link goes. `ask` starts a request in the designer's composer; the student sends it.
 */
export const designerLink = (ask?: string) => `/roadmap?view=curriculum&designer=open${ask ? `&ask=${encodeURIComponent(ask)}` : ""}`;

/** The course percentage from the server (mean progress of its topics towards mastery), 0..1. */
export const courseShare = (c: Course, p: CurriculumProgress | undefined): number => p?.courses[courseKey(c)]?.progress ?? 0;

/** The course before `c` in its track: the highest lower level (an archived one between them is left out of `data`). */
const previousOf = (data: Curriculum, c: Course) =>
  data.courses.filter((x) => x.track === c.track && x.level < c.level).reduce<Course | undefined>((a, x) => (a && a.level > x.level ? a : x), undefined);

/** The course an `after` entry points to: a course key as is, a topic id to the course that holds it; unknown ids give undefined. */
function targetOf(data: Curriculum, entry: string): Course | undefined {
  return entry.includes("/")
    ? data.courses.find((c) => courseKey(c) === entry)
    : data.courses.find((c) => c.units.some((u) => u.topics.some((t) => t.id === entry)));
}

/**
 * Each course's phase by its key: the layers of the `after` graph, counting course n → n−1 of
 * the same track. Phase 1 has no prerequisites; phase n only depends on earlier phases. A cycle
 * (bad data) is cut where it closes.
 */
export function phases(data: Curriculum): Map<string, number> {
  const phase = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (c: Course): number => {
    const key = courseKey(c);
    if (phase.has(key)) return phase.get(key)!;
    if (visiting.has(key)) return 0;
    visiting.add(key);
    const previous = previousOf(data, c);
    const deps = [previous, ...c.after.map((e) => targetOf(data, e))].filter((d): d is Course => !!d && d !== c);
    const p = 1 + Math.max(0, ...deps.map(visit));
    visiting.delete(key);
    phase.set(key, p);
    return p;
  };
  data.courses.forEach(visit);
  return phase;
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
/** A phase's number as the student reads it. */
export const roman = (phase: number) => ROMAN[phase - 1] ?? String(phase);

/** A built course's unit → unit prerequisites: A → B when a topic of B requires one of A, without the ones implied by others (A → C when A → … → C). */
export function unitEdges(c: Course): [string, string][] {
  const unitOf = new Map(c.units.flatMap((u) => u.topics.map((t) => [t.id, u.id] as const)));
  const needs = new Map(c.units.map((u) => [u.id, new Set(u.topics.flatMap((t) => t.requires.map((r) => unitOf.get(r) ?? u.id)))]));
  needs.forEach((set, u) => set.delete(u));
  const below = (u: string, seen = new Set<string>()): Set<string> => {
    for (const n of needs.get(u) ?? []) if (!seen.has(n)) below(n, seen.add(n));
    return seen;
  };
  return c.units.flatMap((u) => {
    const direct = [...needs.get(u.id)!];
    return direct.filter((a) => !direct.some((b) => b !== a && below(b).has(a))).map((a): [string, string] => [a, u.id]);
  });
}

/** A link between units of different courses, `from` → `to` by unit id. */
export interface UnitLink {
  from: string;
  to: string;
  kind: "after" | "related";
}

/**
 * The links between units of different courses: a topic in `after` (both courses built) joins its
 * unit to the first units of the course that waits; `related` joins the unit that declares it to the
 * other one, once per pair and not again where an `after` joins them.
 */
export function unitLinks(data: Curriculum): UnitLink[] {
  const unitOf = new Map(data.courses.flatMap((c) => c.units.flatMap((u) => u.topics.map((t) => [t.id, { u: u.id, c }] as const))));
  const links = new Map<string, UnitLink>();
  const add = (from: string, to: string, kind: UnitLink["kind"]) => {
    const pair = [from, to].sort().join(">");
    if (!links.has(pair)) links.set(pair, { from, to, kind });
  };
  for (const c of data.courses.filter((x) => !isSketch(x))) {
    const edges = unitEdges(c);
    const firsts = c.units.filter((u) => !edges.some(([, to]) => to === u.id));
    for (const e of c.after) {
      const at = unitOf.get(e);
      if (at && at.c !== c) firsts.forEach((u) => add(at.u, u.id, "after"));
    }
  }
  for (const c of data.courses)
    for (const u of c.units)
      for (const r of u.topics.flatMap((t) => t.related)) {
        const at = unitOf.get(r);
        if (at && at.c !== c) add(u.id, at.u, "related");
      }
  return [...links.values()];
}

/** A link between whole courses by key: the previous course of the track and each `after` not drawn between units, or an `alongside`; once per pair. */
export interface CourseLink {
  from: string;
  to: string;
  kind: "after" | "alongside";
}

export function courseLinks(data: Curriculum): CourseLink[] {
  const links = new Map<string, CourseLink>();
  for (const c of data.courses) {
    const to = courseKey(c);
    const add = (x: Course | undefined, kind: CourseLink["kind"]) => {
      const from = x && courseKey(x);
      const pair = [from, to].sort().join(">");
      if (from && from !== to && !links.has(pair)) links.set(pair, { from, to, kind });
    };
    add(previousOf(data, c), "after");
    // A topic of a built course, when this one is built too, is a UnitLink.
    c.after.filter((e) => e.includes("/") || isSketch(c)).forEach((e) => add(targetOf(data, e), "after"));
    c.alongside.forEach((e) => add(targetOf(data, e), "alongside"));
  }
  return [...links.values()];
}

/**
 * Each program (studyaid-client/programs) with its tracks and courses, as a curriculum of its own; a program without courses has no tab.
 * With `archived`, the programs of the archived courses.
 */
export function roadmapPrograms(all: Curriculum, archived = false): (Curriculum & { id: string })[] {
  const data = syllabusPart(all, archived);
  return programs(data, archived)
    .map((p) => ({ id: p.id, tracks: data.tracks.filter((t) => p.tracks.includes(t.id)), courses: data.courses.filter((c) => p.tracks.includes(c.track)) }))
    .filter((p) => p.courses.length);
}

export type UnitState = "done" | "placed" | "started" | "open" | "locked";

/**
 * How many of `topics` are done by practice and how many are only placed by the course diagnostic: one right
 * multiple-choice answer there meets the order, but it is not practice, so the two are never counted together.
 * `inPractice`: worked on by an exercise and not done yet (`phase`), the work that the percentage does not show.
 */
export function topicCounts(topics: readonly { id: string }[], p: CurriculumProgress["topics"] | undefined): { practiced: number; placed: number; inPractice: number; total: number } {
  const placed = topics.filter((t) => p?.[t.id]?.placed).length;
  const inPractice = topics.filter((t) => p?.[t.id]?.phase === "in_practice").length;
  return { practiced: topics.filter((t) => p?.[t.id]?.done && !p[t.id]!.placed).length, placed, inPractice, total: topics.length };
}

/**
 * Each unit's state: done (every topic done by practice), placed (every topic done, some only placed by
 * the diagnostic), started (some topic worked), open (what it needs is done) or locked. A placed unit
 * unlocks what follows it, as a done one does. A unit needs its parents in the course, the unit of another course it waits for,
 * and, for a course's first units, the courses before it.
 */
export function unitStates(data: Curriculum, p: CurriculumProgress | undefined): Map<string, UnitState> {
  const units = data.courses.flatMap((c) => c.units);
  const topics = (id: string) => units.find((u) => u.id === id)!.topics.filter((t) => !t.retired);
  const done = (id: string) => topics(id).every((t) => p?.topics[t.id]?.done);
  const needs = new Map(units.map((u) => [u.id, [] as string[]]));
  data.courses.forEach((c) => unitEdges(c).forEach(([a, b]) => needs.get(b)!.push(a)));
  unitLinks(data).forEach((l) => l.kind === "after" && needs.get(l.to)!.push(l.from));
  const courseDone = (key: string) => {
    const c = data.courses.find((x) => courseKey(x) === key);
    return !!c && !isSketch(c) && c.units.every((u) => done(u.id));
  };
  const blocked = new Set(
    courseLinks(data)
      .filter((l) => l.kind === "after" && !courseDone(l.from))
      .map((l) => l.to),
  );
  const state = new Map<string, UnitState>();
  for (const c of data.courses)
    for (const u of c.units) {
      const first = !unitEdges(c).some(([, b]) => b === u.id);
      state.set(
        u.id,
        done(u.id)
          ? topics(u.id).some((t) => p?.topics[t.id]?.placed)
            ? "placed"
            : "done"
          : topics(u.id).some((t) => p?.topics[t.id]?.done || p?.topics[t.id]?.exercises)
            ? "started"
            : needs.get(u.id)!.every(done) && !(first && blocked.has(courseKey(c)))
              ? "open"
              : "locked",
      );
    }
  return state;
}
