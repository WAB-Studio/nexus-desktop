// The banner of a profile without one: its paths as the lines of a transit map. It comes from their names alone, so the
// same paths give the same map to whoever looks, in whatever order they come.

/** As the server's banners: 5 times as wide as it is tall. */
export const MAP = { width: 1200, height: 240 };
/** Heights a line runs at, one line in each: they only meet where they cross. */
const LANES = [36, 70, 104, 138, 172, 206];
const COLORS = 6;
const STRETCHES = 4;
/** Clear of a bend or of the next one, for a station. */
const CLEAR = 28;

export interface Line {
  /** 1 to 6, as the tracks' colours (tokens.css). */
  color: number;
  d: string;
  stations: { x: number; y: number }[];
}

const hash = (text: string) => [...text].reduce((h, char) => Math.imul(h ^ char.codePointAt(0)!, 16777619) >>> 0, 2166136261);

/** Numbers from 0 to 1, always the same for `seed` (mulberry32). */
function numbersFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export function transitMap(names: string[]): Line[] {
  const lines = [...new Set(names)].sort().slice(0, LANES.length);
  const next = numbersFrom(hash(lines.join("\n")));
  const shuffled = () => LANES.map((lane) => ({ lane, at: next() })).sort((a, b) => a.at - b.at).map(({ lane }) => lane);
  const stretch = MAP.width / STRETCHES;
  // Where each stretch starts: all lines bend there, at 45°, so two never run together.
  const starts = Array.from({ length: STRETCHES }, (_, at) => (at ? at * stretch + (next() - 0.5) * 60 : -20));
  const lanes = starts.map(shuffled);
  const taken = new Set<number>();
  return lines.map((name, line) => {
    let color = hash(name) % COLORS;
    while (taken.has(color)) color = (color + 1) % COLORS;
    taken.add(color);
    let y = lanes[0]![line]!;
    let d = `M${starts[0]} ${y}`;
    const stations = starts.map((start, at) => {
      const to = lanes[at]![line]!;
      const bent = start + Math.abs(to - y);
      if (at) d += `H${start.toFixed()}L${bent.toFixed()} ${to}`;
      y = to;
      const from = Math.max(bent, 0) + CLEAR;
      const until = (starts[at + 1] ?? MAP.width) - CLEAR;
      return { x: Math.round(from + next() * (until - from)), y };
    });
    return { color: color + 1, d: `${d}H${MAP.width + 20}`, stations };
  });
}
