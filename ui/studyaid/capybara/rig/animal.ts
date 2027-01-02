// The capybara as a rig: a pose says how each part is, and `draw` writes it. In the dark theme the same pose is drawn at
// night, lit from the right by a paper lantern that floats in front of it; in the light one, where a scene fills its place,
// by the sun.
import { DRAWING } from "./drawing";
import { clamp, mix, parse, rot, smooth, str, track, warp, type Path, type Point, type Segment } from "./helpers";

/** Where a point of the drawing goes; `w`, how much it belongs to the head (1 for what is worn on it). */
type Mapper = (p: Point, w?: number) => Point;
/** `left`, `right`: how far each end goes, the caps kept. */
interface Bar {
  scale?: number;
  opacity: number;
  x?: number;
  y?: number;
  left?: number;
  right?: number;
}
export interface Pose {
  x: number;
  y: number;
  /** How much the trunk swells, in units. */
  breath: number;
  head: { rot: number; x: number; y: number };
  ear: { rot: number };
  /** `lid`: 1 open, 0 shut. */
  eye: { x: number; y: number; lid: number };
  /** `wave(x)`: how far the surface goes down (+) or up (-) there. */
  water: { wave: (x: number) => number; parts: Record<Part, Bar> };
  /** These three, when the scene draws them its own way. */
  map?: Mapper | null;
  outline?: (map: Mapper) => Path;
  eyePath?: (map: Mapper) => Path | string;
}
export type Parts = (name: string) => Element;

/** The theme's. */
export const C = { body: "var(--color-capybara)", eye: "var(--color-bg)", water: "var(--color-accent)", ink: "var(--color-text)" };
/** The night's, the same in every theme. */
export const N = {
  sky: "#24406f",
  halo: "#345486",
  water: "#182c52",
  dark: "#121a33",
  warm: "#e8994a",
  lamp: "#ffd27a",
  wood: "#8a4a2c",
  eye: "#d9b27a",
};
/** The day's, where a scene fills its place. Each pair, a fade. `far`, behind the animal; `haze`, over the far water. */
export const D = {
  sky: ["#a9d5dd", "#eff6e6"],
  water: ["#7ab8ac", "#cfe6da"],
  body: ["#855530", "#b9814a"],
  dark: "#48877a",
  warm: "#f7cd8b",
  lamp: "#fffdf0",
  eye: "#fbf1e0",
  far: 
    '<circle cx="852" cy="222" r="101" fill="#fdf3c8" opacity="0.4"/><circle cx="852" cy="222" r="68" fill="#fdf3c8"/><circle cx="852" cy="222" r="44" fill="#fffbe6"/><g fill="#fff" opacity="0.9"><path transform="translate(192 285) scale(1.05)" d="M0 0C-26 0-30-34-4-38C-2-70 42-78 58-50C76-66 108-54 106-26C130-24 130 0 110 0Z"/><path transform="translate(-330 360) scale(1.3)" d="M0 0C-26 0-30-34-4-38C-2-70 42-78 58-50C76-66 108-54 106-26C130-24 130 0 110 0Z"/><path transform="translate(790 420) scale(1.15)" d="M0 0C-26 0-30-34-4-38C-2-70 42-78 58-50C76-66 108-54 106-26C130-24 130 0 110 0Z"/><path transform="translate(1290 330) scale(1.4)" d="M0 0C-26 0-30-34-4-38C-2-70 42-78 58-50C76-66 108-54 106-26C130-24 130 0 110 0Z"/></g><path fill="#bbdac6" d="M-1200 640V560C-900 500-700 540-480 520S-60 470 130 500S420 560 600 535S900 500 1100 520S1500 560 1800 500S2200 520 2400 540V640Z"/><path fill="#8dbda3" d="M-1200 640V600C-800 560-500 590-200 575S200 590 420 600S760 575 960 585S1400 600 1700 570S2200 590 2400 580V640Z"/>',
  haze: '<g fill="#ffffff" opacity="0.45"><rect x="-500" y="640" width="260" height="8" rx="4"/><rect x="120" y="668" width="120" height="8" rx="4"/><rect x="960" y="650" width="220" height="8" rx="4"/><rect x="700" y="700" width="90" height="8" rx="4"/></g>',
};
/** At night, by day where it fills its place, or `false`: only the drawing, in the theme's colours. */
export type Lit = boolean | "day";
export const lookOf = (lit: Lit) => (lit === "day" ? D : N);

/** A CSS cubic-bezier. */
export const bez = (x1: number, y1: number, x2: number, y2: number) => (k: number) => {
  if (k <= 0 || k >= 1) return clamp(k);
  const at = (u: number, a: number, b: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3;
  let [from, to] = [0, 1];
  for (let i = 0; i < 30; i++) {
    const u = (from + to) / 2;
    if (at(u, x1, x2) < k) from = u;
    else to = u;
  }
  return at((from + to) / 2, y1, y2);
};
export const io = bez(0.42, 0, 0.58, 1);
export const mod = (a: number, n: number) => ((a % n) + n) % n;
/** 0, 1 at the given part of the period, and 0 again. */
export const lean = (t: number, period: number, peak: number) => {
  const k = mod(t, period) / period;
  return k < peak ? io(k / peak) : io((1 - k) / (1 - peak));
};
export const swing = (t: number, period: number) => lean(t, period, 0.5);

/** The waterline: the middle of the first ripple, which hides where the body is cut. */
export const LINE = 621;
export const NECK: Point = [590, 470];
export const EAR: Point = [508, 330];
export const LAMPX = 850;
// The trunk goes on under the waterline, where the water always hides it.
export const BODY = parse(DRAWING.body.replace("V625H298V599", "V690H298V599"), 3);
export const EYE = parse(DRAWING.eye);
const EYE_Y = 331.85;

// left, right, top, bottom, and how much a wave moves it
const BARS = {
  "ripple-1": [211.9, 714.9, 605, 637.6, 1],
  "ripple-2": [266, 757.8, 658.8, 690.6, 0.55],
  "dash-1": [339.3, 562.3, 712.3, 744.6, 0.3],
  "dash-2": [585.8, 695.9, 712.4, 744.3, 0.3],
  "dash-3": [738.1, 812, 605.2, 637.5, 1],
};
type Part = keyof typeof BARS;
export const PARTS = Object.keys(BARS) as Part[];
export const WATER = Object.fromEntries(
  PARTS.map((part) => {
    const [left, right, top, bottom, depth] = BARS[part];
    return [part, { path: bar(left, right, top, bottom), left, right, depth }];
  }),
) as Record<Part, { path: Path; left: number; right: number; depth: number }>;

/** A bar with round ends, its sides cut so a wave bends them. */
function bar(left: number, right: number, top: number, bottom: number): Path {
  const r = (bottom - top) / 2;
  const [a, b, k] = [left + r, right - r, r * 0.5523];
  const n = b - a > 250 ? 6 : 2;
  const side = (from: number, to: number, y: number) =>
    Array.from({ length: n }, (_, i): Segment => {
      const at = (j: number): Point => [from + ((to - from) * j) / n, y];
      return ["C", at(i + 1 / 3), at(i + 2 / 3), at(i + 1)];
    });
  return [
    ["M", [a, top]],
    ...side(a, b, top),
    ["C", [b + k, top], [right, top + r - k], [right, top + r]],
    ["C", [right, bottom - r + k], [b + k, bottom], [b, bottom]],
    ...side(b, a, bottom),
    ["C", [a - k, bottom], [left, bottom - r + k], [left, bottom - r]],
    ["C", [left, top + r - k], [a - k, top], [a, top]],
    ["Z"],
  ];
}

/** 0 in the trunk, 1 in the head, a smooth neck between. */
export const headness = ([x, y]: Point) => smooth(0.2, 0.8, ((x - 470) * 100 - (y - 500) * 150) / 32500);
export const earness = ([x, y]: Point) => smooth(338, 300, y) * smooth(540, 520, x);

/** The calm that never stops: it bobs, blinks, and the water breathes. Whole periods in the scene's duration, and in a
 * phase that waits, so that they meet. `blinks`: when, instead of every so often. */
export function idle(
  t: number,
  { bob = 4, ripple = 5, blinks, blinkEvery = 8 }: { bob?: number; ripple?: number; blinks?: number[]; blinkEvery?: number } = {},
): Pose {
  const shut = blinks
    ? Math.max(0, ...blinks.map((b) => track(t, [[b, 0], [b + 0.16, 1, io], [b + 0.48, 0, io]])))
    : track(mod(t, blinkEvery) / blinkEvery, [[0.94, 0], [0.96, 1, io], [1, 0, io]]);
  const part = (delay: number): Bar => {
    const k = lean(t, ripple, 0.36 + delay * 0.18);
    return { scale: 1 - 0.06 * k, opacity: 1 - 0.4 * k };
  };
  return {
    x: 0,
    y: -10.3 * swing(t, bob),
    breath: 0,
    head: { rot: 0, x: 0, y: 0 },
    ear: { rot: 0 },
    eye: { x: 0, y: 0, lid: 1 - 0.9 * shut },
    water: {
      wave: () => 0,
      parts: {
        "ripple-1": { scale: 1 - 0.02 * lean(t, ripple, 0.36), opacity: 1 },
        "ripple-2": part(0.8),
        "dash-1": part(1.6),
        "dash-2": part(1.6),
        "dash-3": part(1.2),
      },
    },
  };
}

/** Where a point goes inside the floating group. */
export const local = (pose: Pose): Mapper =>
  pose.map ||
  ((p, rigid) => {
    const w = rigid ?? headness(p);
    let q = p;
    if (rigid === undefined) {
      q = rot(q, EAR, pose.ear.rot * earness(p));
      const trunk = pose.breath * (1 - w);
      q = [q[0] + ((trunk * (q[0] - 480)) / 180) * smooth(620, 540, q[1]), q[1] - trunk * 0.5 * smooth(560, 430, q[1])];
    }
    q = rot(q, NECK, pose.head.rot * w);
    return [q[0] + pose.head.x * w, q[1] + pose.head.y * w];
  });

/** The same in the scene, with the bob and every shift of the whole animal. */
export const mapper = (pose: Pose): Mapper => {
  const map = local(pose);
  return (p, w) => {
    const [x, y] = map(p, w);
    return [x + pose.x, y + pose.y];
  };
};

const surface = (wave: Pose["water"]["wave"]) => {
  let d = "";
  for (let x = 1100; x >= 0; x -= x > 150 && x <= 950 ? 30 : 50) d += `L${x} ${(LINE + wave(x)).toFixed(2)}`;
  return d;
};

const LIGHT = parse(
  "M800 322L757 322C742 344 738 372 734 398C728 424 704 436 672 444C656 448 645 462 643 486C641 536 622 576 588 614C570 634 560 650 556 700L720 700L720 500L800 480Z",
  3,
);
// x, y, half its length, half its height, colour, when it peaks, and whether it is the animal's own
const REFLECTIONS: [number, number, number, number, "lamp" | "warm" | "dark", number, boolean?][] = [
  [LAMPX, 640, 52, 8, "lamp", 0.4],
  [LAMPX - 12, 666, 72, 9, "warm", 0.52],
  [LAMPX + 8, 693, 48, 8, "warm", 0.6],
  [LAMPX - 10, 718, 38, 8, "warm", 0.46],
  [LAMPX, 742, 22, 6, "warm", 0.56],
  [630, 643, 40, 7, "warm", 0.5, true],
  [430, 645, 140, 10, "dark", 0.42, true],
  [486, 674, 128, 10, "dark", 0.54, true],
  [440, 702, 84, 9, "dark", 0.6, true],
  [492, 728, 44, 7, "dark", 0.48, true],
];
const FLIES: [number, number, number][] = [[262, 300, 0], [420, 222, 7], [206, 470, 13]];
const lens = (a: number, h: number) =>
  `M${-a} 0C${-a * 0.6} ${-h * 1.25} ${a * 0.5} ${-h * 1.35} ${a} 0C${a * 0.6} ${h * 1.35} ${-a * 0.5} ${h * 1.25} ${-a} 0Z`;

/** What a scene adds: `sky`… in the order it is drawn. */
interface Slots {
  /** Behind the body, and floats with it: placed with `at.local`. */
  back?: string;
  /** On the animal, and floats with it. */
  worn?: string;
  /** Before the body, behind the water. */
  front?: string;
  /** Over the water. */
  top?: string;
}

export function markup(u: string, { back = "", worn = "", front = "", top = "" }: Slots = {}, lit: Lit = false) {
  const day = lit === "day";
  const look = lookOf(lit);
  const fade = (name: string) => `url(#${u}-${name})`;
  const light = `<clipPath id="${u}-skin"><path id="${u}-skinline"/></clipPath><g clip-path="url(#${u}-skin)"><path id="${u}-light" fill="${look.warm}"/></g>`;
  const animal = `<g id="${u}-float">${back}<path id="${u}-body" fill="${day ? fade("fur") : lit ? N.dark : C.body}"/>${lit ? light : ""}<path id="${u}-eye" fill="${lit ? look.eye : C.eye}"/>${worn}</g>`;
  if (!lit)
    return `<clipPath id="${u}-cut"><path id="${u}-cutline"/></clipPath><g clip-path="url(#${u}-cut)">${animal}</g>${front}<g id="${u}-water" fill="${C.water}">${PARTS.map((part) => `<path id="${u}-${part}"/>`).join("")}</g>${top}`;
  const flies = FLIES.map((_, i) => `<circle id="${u}-fly${i}" fill="${N.lamp}"/>`).join("");
  const reflections = REFLECTIONS.map(
    ([, , a, h, colour], i) => `<g id="${u}-barat${i}"><path id="${u}-bar${i}" fill="${look[colour]}" d="${lens(a, h)}"/></g>`,
  ).join("");
  const lantern = `<g id="${u}-lampat"><g id="${u}-lamp"><path fill="${N.lamp}" d="M827 520C799 536 799 592 827 608H873C901 592 901 536 873 520Z"/><path fill="${N.warm}" d="M809 544C833 551 867 551 891 544L893 551C867 558 833 558 807 551ZM807 577C833 584 867 584 893 577L891 584C867 591 833 591 809 584Z"/><path fill="${N.wood}" d="M824 510H876A4 4 0 0 1 880 514V523H820V514A4 4 0 0 1 824 510ZM805 604H895L887 628H813Z"/></g></g>`;
  const box = 'x="128" y="130" width="800" height="655"';
  if (day) {
    const fades = [fadeOf(u, "sky", D.sky, [0, 130, 0, LINE]), fadeOf(u, "deep", D.water, [0, LINE, 0, 785]), fadeOf(u, "fur", D.body, [330, 620, 720, 320])].join("");
    return `${fades}<clipPath id="${u}-tile"><rect ${box} rx="96"/></clipPath><g clip-path="url(#${u}-tile)"><rect ${box} fill="${fade("sky")}"/>${D.far}${animal}${front}<path id="${u}-sea" fill="${fade("deep")}"/>${D.haze}${reflections}${top}</g>`;
  }
  return `<clipPath id="${u}-tile"><rect ${box} rx="96"/></clipPath><g clip-path="url(#${u}-tile)"><rect ${box} fill="${N.sky}"/><circle cx="${LAMPX}" cy="562" r="190" fill="${N.halo}"/>${flies}${animal}${front}<path id="${u}-sea" fill="${N.water}"/>${reflections}${lantern}${top}</g>`;
}

const fadeOf = (u: string, name: string, [from, to]: string[], [x1, y1, x2, y2]: number[]) =>
  `<linearGradient id="${u}-${name}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;

/** What `markup` draws lit, to the edges of `viewBox`: the sky and the water go on to its edges. */
export function widen(scene: string, u: string, viewBox: string, lit: Lit) {
  const [x, y, w, h] = viewBox.split(" ").map(Number);
  const [right, bottom] = [x + w, y + h];
  const sea = `<path fill="${lit === "day" ? `url(#${u}-deep)` : N.water}" d="M${x} ${LINE}H60V${bottom}H${x}ZM1040 ${LINE}H${right}V${bottom}H1040ZM0 790H1100V${bottom}H0Z"/>`;
  return scene
    .replaceAll('x="128" y="130" width="800" height="655"', `x="${x}" y="${y}" width="${w}" height="${h}"`)
    .replace('rx="96"', 'rx="0"')
    .replace(`<path id="${u}-sea"`, `${sea}$&`);
}

/** A bar (`bars`, other than the drawing's) as the waves and its own stretching leave it, before its scale and its shift. */
export const waterPath = (part: Part, { x = 0, y = 0, left = 0, right = 0 }: Omit<Bar, "opacity">, wave: Pose["water"]["wave"], bars = WATER) => {
  const { path, left: start, right: end, depth } = bars[part];
  return warp(path, ([px, py]) => {
    const e = smooth(start + 24, end - 24, px);
    const X = px + left * (1 - e) + right * e;
    return [X, py + y + wave(X + x) * depth];
  });
};

/** The night's own time, which goes on while the animal repeats a phase. `stage` sets it. */
export const clock = { now: 0 };

/** Writes the pose, and answers where a point is in the scene; `at.local`, inside the floating group. */
export function draw($: Parts, pose: Pose, lit: Lit = false) {
  const map = local(pose);
  const { eye } = pose;
  const { wave, parts } = pose.water;
  const set = (name: string, d: Path | string) => $(name).setAttribute("d", typeof d === "string" ? d : str(d));
  const move = (name: string, transform: string) => $(name).setAttribute("transform", transform);
  const body = str(pose.outline ? pose.outline(map) : warp(BODY, (p) => map(p)));
  move("float", `translate(${pose.x.toFixed(2)} ${pose.y.toFixed(2)})`);
  set("body", body);
  set("eye", pose.eyePath ? pose.eyePath(map) : warp(EYE, ([x, y]) => map([x + eye.x, EYE_Y + eye.y + (y - EYE_Y) * eye.lid], 1)));
  if (lit) {
    const t = clock.now;
    set("skinline", body);
    set("light", warp(LIGHT, (p) => map(p)));
    set("sea", `M1100 800${surface(wave)}L0 800Z`);
    const under = smooth(0, 260, pose.y);
    REFLECTIONS.forEach(([x, y, , , , peak, own], i) => {
      move(`bar${i}`, `scale(${(1 - 0.16 * lean(t, 5, peak)).toFixed(4)} 1)`);
      move(`barat${i}`, `translate(${(x + (own ? pose.x : 0)).toFixed(2)} ${(y + wave(x) * 0.5).toFixed(2)}) scale(${own ? mix(1, 0.7, under).toFixed(4) : 1} 1)`);
    });
    if (lit === "day") return Object.assign(mapper(pose), { local: map });
    move("lamp", `translate(0 ${(-5 * lean(t, 5, 0.55)).toFixed(2)}) rotate(${(1.6 * Math.sin((2 * Math.PI * t) / 10)).toFixed(3)} ${LAMPX} 612)`);
    move("lampat", `translate(0 ${(wave(LAMPX) * 0.8).toFixed(2)})`);
    FLIES.forEach(([x, y, late], i) => {
      const a = (2 * Math.PI * (t + late)) / 20;
      const fly = $(`fly${i}`);
      fly.setAttribute("cx", (x + 22 * Math.sin(a)).toFixed(2));
      fly.setAttribute("cy", (y + 12 * Math.sin(2 * a)).toFixed(2));
      fly.setAttribute("r", (3.4 + 1.8 * Math.cos(2 * a)).toFixed(2));
    });
  } else {
    for (const part of PARTS) {
      const { scale = 1, opacity, x = 0 } = parts[part];
      const middle = (WATER[part].left + WATER[part].right) / 2;
      set(part, waterPath(part, parts[part], wave));
      move(part, `translate(${(middle + x).toFixed(2)} 0) scale(${scale.toFixed(4)} 1) translate(${-middle} 0)`);
      $(part).setAttribute("opacity", opacity.toFixed(3));
    }
    set("cutline", `M1100-900${surface(wave)}L0-900Z`);
  }
  return Object.assign(mapper(pose), { local: map });
}
