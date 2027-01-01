// What the scenes move with: curves of time, in seconds, and paths as points. All of it is pure.
export type Point = [number, number];
/** `["M", p]`, `["C", p, p, p]` or `["Z"]`. */
export type Segment = [string, ...Point[]];
export type Path = Segment[];
type Ease = (k: number) => number;
/** A time, the value there, and how it is reached. */
type Key<T> = [number, T, (Ease | keyof typeof E)?];

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Numbers, or lists of them as deep as they come. */
export function mix<T>(a: T, b: T, k: number): T;
export function mix(a: unknown, b: unknown, k: number): unknown {
  return Array.isArray(a) ? a.map((v, i) => mix(v, (b as unknown[])[i], k)) : (a as number) + ((b as number) - (a as number)) * k;
}

export const smooth = (a: number, b: number, x: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

export const E = {
  lin: (k: number) => k,
  in: (k: number) => k ** 3,
  out: (k: number) => 1 - (1 - k) ** 3,
  inOut: (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2),
  sine: (k: number) => (1 - Math.cos(Math.PI * k)) / 2,
  in2: (k: number) => k * k,
  out2: (k: number) => 1 - (1 - k) ** 2,
  out5: (k: number) => 1 - (1 - k) ** 5,
  hold: () => 0,
  back: (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
};

/** From key to key, stopping at each. */
export function track<T>(t: number, keys: Key<T>[]): T {
  const next = keys.findIndex(([time]) => t <= time);
  if (next === 0) return keys[0][1];
  if (next < 0) return keys.at(-1)![1];
  const [a, from] = keys[next - 1];
  const [b, to, ease = "inOut"] = keys[next];
  return mix(from, to, (typeof ease === "function" ? ease : E[ease])((t - a) / (b - a)));
}

/** One smooth curve through the keys without stopping: a monotone cubic, flat at its extremes and its ends. */
export function flow(t: number, keys: [number, number][]) {
  const last = keys.length - 1;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[last][0]) return keys[last][1];
  const slope = (i: number) => (keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]);
  const speed = (i: number) => {
    if (i === 0 || i === last) return 0;
    const [a, b] = [slope(i - 1), slope(i)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const h = keys[i + 1][0] - keys[i][0];
  const k = (t - keys[i][0]) / h;
  const [k2, k3] = [k * k, k ** 3];
  return (2 * k3 - 3 * k2 + 1) * keys[i][1] + (k3 - 2 * k2 + k) * h * speed(i) + (3 * k2 - 2 * k3) * keys[i + 1][1] + (k3 - k2) * h * speed(i + 1);
}

/** A wobble that starts at `t0` from zero and settles. */
export const spring = (t: number, t0: number, amp: number, hz: number, decay: number) =>
  t <= t0 ? 0 : amp * Math.exp(-decay * (t - t0)) * Math.sin(2 * Math.PI * hz * (t - t0));

export const rot = ([x, y]: Point, [cx, cy]: Point, degrees: number): Point => {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};

/** An SVG arc as cubics. */
function arc([x0, y0]: Point, rx: number, ry: number, tilt: number, large: number, sweep: number, [x, y]: Point) {
  const p = (tilt * Math.PI) / 180;
  const [c, s] = [Math.cos(p), Math.sin(p)];
  const [dx, dy] = [(x0 - x) / 2, (y0 - y) / 2];
  const [u, v] = [c * dx + s * dy, -s * dx + c * dy];
  const short = Math.sqrt(Math.max(1, (u * u) / (rx * rx) + (v * v) / (ry * ry)));
  [rx, ry] = [Math.abs(rx) * short, Math.abs(ry) * short];
  const below = rx * rx * v * v + ry * ry * u * u;
  const q = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - below) / below));
  const [a, b] = [(q * rx * v) / ry, (-q * ry * u) / rx];
  const [cx, cy] = [c * a - s * b + (x0 + x) / 2, s * a + c * b + (y0 + y) / 2];
  const start = Math.atan2((v - b) / ry, (u - a) / rx);
  let turn = Math.atan2((-v - b) / ry, (-u - a) / rx) - start;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  const n = Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9);
  const step = turn / n;
  const h = (4 / 3) * Math.tan(step / 4);
  const at = (X: number, Y: number): Point => [cx + c * rx * X - s * ry * Y, cy + s * rx * X + c * ry * Y];
  return Array.from({ length: n }, (_, i): [Point, Point, Point] => {
    const [A, B] = [start + i * step, start + (i + 1) * step];
    return [
      at(Math.cos(A) - h * Math.sin(A), Math.sin(A) + h * Math.cos(A)),
      at(Math.cos(B) + h * Math.sin(B), Math.sin(B) - h * Math.cos(B)),
      at(Math.cos(B), Math.sin(B)),
    ];
  });
}

/** A path's `d` (M L H V C S Q A Z) as cubics only, each cut in `cuts`, so a warp bends it smoothly. */
export function parse(d: string, cuts = 1): Path {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g)!;
  const out: Path = [];
  let i = 0;
  let command = "";
  let p: Point = [0, 0];
  let start = p;
  /** The last cubic's second handle, which an S goes on from. */
  let handle: Point | null = null;
  const num = () => Number(tokens[i++]);
  const cubic = (a: Point, b: Point, c: Point) => {
    let [q0, q1, q2] = [p, a, b];
    for (let n = cuts; n > 1; n--) {
      const k = 1 / n;
      const [A, B, C] = [mix(q0, q1, k), mix(q1, q2, k), mix(q2, c, k)];
      const [D, F] = [mix(A, B, k), mix(B, C, k)];
      const G = mix(D, F, k);
      out.push(["C", A, D, G]);
      [q0, q1, q2] = [G, F, C];
    }
    out.push(["C", q1, q2, c]);
    p = c;
  };
  const line = (to: Point) => cubic(mix(p, to, 1 / 3), mix(p, to, 2 / 3), to);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++];
    const kind = command.toUpperCase();
    const [ox, oy] = command === kind ? [0, 0] : p;
    const point = (): Point => [num() + ox, num() + oy];
    const before = handle;
    handle = null;
    if (kind === "Z") {
      if (Math.hypot(p[0] - start[0], p[1] - start[1]) > 0.01) line(start);
      out.push(["Z"]);
      p = start;
    } else if (kind === "M") {
      p = start = point();
      out.push(["M", p]);
      command = command === "m" ? "l" : "L";
    } else if (kind === "L") line(point());
    else if (kind === "H") line([num() + ox, p[1]]);
    else if (kind === "V") line([p[0], num() + oy]);
    else if (kind === "C" || kind === "S") {
      const a = kind === "C" ? point() : before ? mix(before, p, 2) : p;
      handle = point();
      cubic(a, handle, point());
    } else if (kind === "Q") {
      const [q, to] = [point(), point()];
      cubic(mix(p, q, 2 / 3), mix(to, q, 2 / 3), to);
    } else if (kind === "A") {
      const [rx, ry, tilt, large, sweep] = [num(), num(), num(), num(), num()];
      for (const curve of arc(p, rx, ry, tilt, large, sweep, point())) cubic(...curve);
    }
  }
  return out;
}

export const warp = (path: Path, move: (p: Point) => Point): Path =>
  path.map(([command, ...points]) => [command, ...points.map((p) => move(p))]);

/** Between two paths of the same commands. */
export const blend = (a: Path, b: Path, k: number): Path =>
  a.map(([command, ...points], i) => [command, ...mix(points, b[i].slice(1) as Point[], k)]);

export const str = (path: Path) =>
  path.map(([command, ...points]) => command + points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" ")).join("");
