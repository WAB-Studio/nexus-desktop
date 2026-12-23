// The geometry of the program map (/roadmap), at a fixed size: the page pans and zooms it. Phases
// are columns left to right, tracks rows (in the order that keeps linked tracks next to each other,
// a line between rows). Each course is a card holding its own map: its units as nodes by layer, left
// to right, joined by their prerequisites; a sketch lists its outline. Courses join card to card,
// bending in the gap after the earlier phase (each bend at its own x), or along the gaps between rows
// when phases lie between them, so a line never crosses a card; a unit another course waits
// for joins node to node; courses taken alongside, a dashed line between their cards. A course opened on its own
// lists its units instead (unitLanes).

import type { Course, Curriculum, Unit } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { courseLinks, isSketch, phases, unitEdges, unitLinks } from "./roadmap";

export const CARD = { w: 300, head: 64 };
/** A unit node inside a map card, the gaps between layers and rows, a sketch's outline line and width. */
export const NODE = { w: 160, h: 68, layer: 36, row: 12, pad: 18, line: 30, sketch: 340 };
const GAP = { col: 112, row: 64 };
const PAD = { left: 168, top: 40 };

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Point = [number, number];
/** A course's own map, in card coordinates: its unit nodes and the links between them. */
interface SubMap {
  w: number;
  h: number;
  nodes: (Rect & { unit: Unit; layer: number; row: number })[];
  edges: { from: string; to: string; points: Point[] }[];
}
export interface Card extends Rect {
  course: Course;
  sub: SubMap;
}
interface Edge {
  kind: "course" | "unit" | "alongside";
  /** The track whose color it takes (a unit another course waits for). */
  track?: string;
  points: Point[];
}
export interface ProgramMap {
  w: number;
  h: number;
  phase: Map<string, number>;
  tracks: { id: string; y: number; h: number }[];
  columns: { phase: number; x: number; w: number }[];
  cards: Card[];
  edges: Edge[];
}

/** A built course's units by layer (longest path) and row; an edge that skips layers keeps its source's row free. */
function grid(c: Course, edges: [string, string][]) {
  const parents = (u: string) => edges.filter(([, b]) => b === u).map(([a]) => a);
  const layer = new Map<string, number>();
  const visit = (u: string, seen = new Set<string>()): number => {
    if (layer.has(u) || seen.has(u)) return layer.get(u) ?? 0;
    seen.add(u);
    layer.set(u, 1 + Math.max(-1, ...parents(u).map((p) => visit(p, seen))));
    return layer.get(u)!;
  };
  c.units.forEach((u) => visit(u.id));
  const depth = 1 + Math.max(...layer.values());
  const row = new Map<string, number>();
  const used = Array.from({ length: depth }, () => new Set<number>());
  for (let l = 0; l < depth; l++) {
    for (const [a, b] of edges) if (layer.get(a)! < l && l < layer.get(b)!) used[l]!.add(row.get(a)!);
    const here = c.units.filter((u) => layer.get(u.id) === l);
    const next = (u: Unit) => edges.some(([a, b]) => a === u.id && layer.get(b) === l + 1);
    for (const u of [...here.filter(next), ...here.filter((u) => !next(u))]) {
      const ps = parents(u.id).map((p) => row.get(p)!);
      const want = ps.reduce((s, x) => s + x, 0) / (ps.length || 1);
      const free = [...Array(c.units.length * 2).keys()].filter((x) => !used[l]!.has(x));
      const at = free.sort((x, y) => Math.abs(x - want) - Math.abs(y - want) || x - y)[0]!;
      row.set(u.id, at);
      used[l]!.add(at);
    }
  }
  return { layer, row, depth, rows: Math.max(...used.map((s) => (s.size ? Math.max(...s) + 1 : 1))) };
}

/** A course's map inside its card: units by layer left to right, each link along its source's row and turning in the gap before its target; a sketch, its outline one per line. */
function subMap(c: Course): SubMap {
  if (isSketch(c)) return { w: NODE.sketch, h: CARD.head + 8 + c.outline.length * NODE.line + NODE.pad, nodes: [], edges: [] };
  const edges = unitEdges(c);
  const g = grid(c, edges);
  // One under another, as wide as their card.
  const wide = g.depth === 1 ? CARD.w - 2 * NODE.pad : NODE.w;
  const nodes = c.units.map((u) => ({
    unit: u,
    layer: g.layer.get(u.id)!,
    row: g.row.get(u.id)!,
    x: NODE.pad + g.layer.get(u.id)! * (NODE.w + NODE.layer),
    y: CARD.head + 8 + g.row.get(u.id)! * (NODE.h + NODE.row),
    w: wide,
    h: NODE.h,
  }));
  const at = new Map(nodes.map((n) => [n.unit.id, n]));
  return {
    w: Math.max(CARD.w, 2 * NODE.pad + g.depth * NODE.w + (g.depth - 1) * NODE.layer),
    h: CARD.head + 8 + g.rows * (NODE.h + NODE.row) - NODE.row + NODE.pad,
    nodes,
    edges: edges.map(([a, b]) => {
      const [A, B] = [at.get(a)!, at.get(b)!];
      const [ay, by, turn] = [A.y + NODE.h / 2, B.y + NODE.h / 2, B.x - NODE.layer / 2];
      return { from: a, to: b, points: [[A.x + NODE.w, ay], [turn, ay], [turn, by], [B.x, by]] };
    }),
  };
}

/** The tracks in the order with linked tracks closest (a co-requisite weighs most), ties keeping the syllabus order. */
function trackOrder(data: Curriculum): string[] {
  const ids = data.tracks.filter((t) => data.courses.some((c) => c.track === t.id)).map((t) => t.id);
  if (ids.length > 6) return ids;
  const trackOf = new Map(data.courses.flatMap((c) => [[courseKey(c), c.track] as const, ...c.units.map((u) => [u.id, c.track] as const)]));
  const pairs = [
    ...courseLinks(data).map((l) => [trackOf.get(l.from)!, trackOf.get(l.to)!, l.kind === "alongside" ? 3 : 1] as const),
    ...unitLinks(data).filter((l) => l.kind === "after").map((l) => [trackOf.get(l.from)!, trackOf.get(l.to)!, 2] as const),
  ];
  const cost = (o: string[]) => pairs.reduce((s, [a, b, w]) => s + w * Math.abs(o.indexOf(a) - o.indexOf(b)), 0) + o.reduce((s, t, i) => s + Math.abs(ids.indexOf(t) - i) * 0.01, 0);
  const perms = (xs: string[]): string[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms(xs.filter((_, j) => j !== i)).map((r) => [x, ...r])));
  return perms(ids).sort((a, b) => cost(a) - cost(b))[0]!;
}

export function layoutMap(data: Curriculum): ProgramMap {
  const phase = phases(data);
  const phaseOf = (c: Course) => phase.get(courseKey(c))!;
  const subs = new Map(data.courses.map((c) => [c, subMap(c)]));
  let y = PAD.top;
  const tracks = trackOrder(data).map((id) => {
    const h = Math.max(...data.courses.filter((c) => c.track === id).map((c) => subs.get(c)!.h));
    const row = { id, y, h };
    y += h + GAP.row;
    return row;
  });
  // Without other tracks there are no names to leave room for.
  let x = tracks.length > 1 ? PAD.left : 0;
  const columns = Array.from({ length: Math.max(...phase.values()) }, (_, i) => {
    const column = { phase: i + 1, x, w: Math.max(...data.courses.filter((c) => phaseOf(c) === i + 1).map((c) => subs.get(c)!.w)) };
    x += column.w + GAP.col;
    return column;
  });
  const cards: Card[] = data.courses.map((c) => ({
    course: c,
    sub: subs.get(c)!,
    x: columns[phaseOf(c) - 1]!.x,
    y: tracks.find((t) => t.id === c.track)!.y,
    w: subs.get(c)!.w,
    h: subs.get(c)!.h,
  }));
  const cardOf = new Map(cards.map((k) => [courseKey(k.course), k]));
  const nodeOf = new Map(cards.flatMap((k) => k.sub.nodes.map((n) => [n.unit.id, { ...n, card: k, x: k.x + n.x, y: k.y + n.y }] as const)));

  // Lines in a gap (`key`: a column's or a row's), each one off its middle where their spans overlap.
  const lanes = new Map<string, { k: number; lo: number; hi: number }[]>();
  const lane = (key: string, middle: number, a: number, b: number) => {
    const list = lanes.get(key) ?? [];
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    let k = 0;
    while (list.some((l) => l.k === k && l.lo <= hi && lo <= l.hi)) k++;
    lanes.set(key, [...list, { k, lo, hi }]);
    return middle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14;
  };
  /** A vertical line in the gap after phase `col`. */
  const bendX = (col: number, y1: number, y2: number) => lane(`col${col}`, columns[col]!.x + columns[col]!.w + GAP.col / 2, y1, y2);
  const edges: Edge[] = [];
  // Straight, or one bend in the gap after A's phase. When a card of B's row lies in a phase between them, along the
  // gaps instead, never across it: after A's phase, then the gap between B's row and A's side of it, then before B's phase.
  const cardToCard = (A: Card, B: Card): Point[] => {
    const [ay, by, from, to] = [A.y + 32, B.y + 32, phaseOf(A.course), phaseOf(B.course)];
    if (!cards.some((k) => k.course.track === B.course.track && phaseOf(k.course) > from && phaseOf(k.course) < to)) {
      if (ay === by) return [[A.x + A.w, ay], [B.x, by]];
      const x = bendX(from - 1, ay, by);
      return [[A.x + A.w, ay], [x, ay], [x, by], [B.x, by]];
    }
    const row = tracks.find((t) => t.id === B.course.track)!;
    const below = A.y >= B.y;
    const x1 = columns[from - 1]!.x + columns[from - 1]!.w + GAP.col / 2;
    const x2 = columns[to - 2]!.x + columns[to - 2]!.w + GAP.col / 2;
    const gy = lane(`row${row.id}${below ? "+" : "-"}`, below ? row.y + row.h + GAP.row / 2 : row.y - GAP.row / 2, x1, x2);
    const [bx1, bx2] = [bendX(from - 1, ay, gy), bendX(to - 2, gy, by)];
    return [[A.x + A.w, ay], [bx1, ay], [bx1, gy], [bx2, gy], [bx2, by], [B.x, by]];
  };
  // A course link implied by others (A → C when A → B → C) is not drawn.
  const links = courseLinks(data);
  const after = links.filter((l) => l.kind === "after");
  const reaches = (from: string, to: string, seen = new Set<string>()): boolean =>
    after.some((l) => l.from === from && !seen.has(l.to) && (seen.add(l.to), l.to === to || reaches(l.to, to, seen)));
  const implied = (l: (typeof links)[number]) => after.some((m) => m.from === l.from && m.to !== l.to && reaches(m.to, l.to));
  for (const l of links) {
    const [A, B] = [cardOf.get(l.from)!, cardOf.get(l.to)!];
    if (l.kind === "after") {
      if (!implied(l)) edges.push({ kind: "course", points: cardToCard(A, B) });
    } else if (A.x === B.x) {
      const [U, D] = A.y < B.y ? [A, B] : [B, A];
      edges.push({ kind: "alongside", points: [[U.x + 48, U.y + U.h], [D.x + 48, D.y]] });
    }
  }
  // Node to node: out of the source card through the channel under its header (a first-row unit) or
  // under its bottom (a last-row unit), along the gap, into a first-layer target from the left. Otherwise card to card.
  for (const l of unitLinks(data).filter((x) => x.kind === "after")) {
    const [A, B] = [nodeOf.get(l.from)!, nodeOf.get(l.to)!];
    const top = A.row === 0;
    const bottom = A.row === Math.max(...A.card.sub.nodes.map((n) => n.row));
    let points: Point[];
    if ((top || bottom) && B.layer === 0 && B.card.x > A.card.x) {
      const ch = top ? A.card.y + CARD.head - 2 : A.card.y + A.card.h + 16;
      const [ax, by] = [A.x + A.w / 2, B.y + NODE.h / 2];
      const x = bendX(phaseOf(A.card.course) - 1, ch, by);
      points = [[ax, top ? A.y : A.y + NODE.h], [ax, ch], ...(top ? [[A.card.x + A.card.w, ch] as Point] : []), [x, ch], [x, by], [B.x, by]];
    } else points = cardToCard(A.card, B.card);
    edges.push({ kind: "unit", track: B.card.course.track, points });
  }
  return { w: x - GAP.col + 40, h: y - GAP.row + 40, phase, tracks, columns, cards, edges };
}

/** A built course's units in reading order (layer, then row) and their links as row spans: `lane` -1 runs down the dots' line, else an extra lane beside it. */
export function unitLanes(c: Course) {
  const edges = unitEdges(c);
  const g = grid(c, edges);
  const units = [...c.units].sort((a, b) => g.layer.get(a.id)! - g.layer.get(b.id)! || g.row.get(a.id)! - g.row.get(b.id)!);
  const index = new Map(units.map((u, i) => [u.id, i]));
  const ends: number[] = [];
  const links = edges
    .map(([a, b]) => ({ from: index.get(a)!, to: index.get(b)! }))
    .sort((x, y) => x.from - y.from || x.to - y.to)
    .map((s) => {
      if (s.to === s.from + 1) return { ...s, lane: -1 };
      let k = ends.findIndex((end) => end < s.from);
      if (k < 0) k = ends.push(0) - 1;
      ends[k] = s.to;
      return { ...s, lane: k };
    });
  return { units, links, lanes: ends.length };
}

/** An orthogonal polyline as a path with rounded corners. */
export function rounded(points: Point[], r = 10): string {
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M ${x} ${y}`;
      const next = points[i + 1];
      if (!next) return `L ${x} ${y}`;
      const [px, py] = points[i - 1]!;
      const k = Math.min(r, Math.hypot(x - px, y - py) / 2, Math.hypot(next[0] - x, next[1] - y) / 2);
      const a = [x - Math.sign(x - px) * k, y - Math.sign(y - py) * k];
      const b = [x + Math.sign(next[0] - x) * k, y + Math.sign(next[1] - y) * k];
      return `L ${a[0]} ${a[1]} Q ${x} ${y} ${b[0]} ${b[1]}`;
    })
    .join(" ");
}

/** A small arrow head pointing right, its tip at `tip`. */
export const arrowHead = ([x, y]: Point) => `M ${x} ${y} L ${x - 6.5} ${y - 3.5} L ${x - 6.5} ${y + 3.5} Z`;
