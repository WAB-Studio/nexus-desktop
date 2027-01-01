// A tiny one, 40 px wide, that swims along a path of the roadmap from one point to another and waits there.
// It draws only the swimmer, over a path the map has: `d`, in a box of `w` by `h`; `from`, `to`: 0 to 1 along it (some 26
// units before a point, so as not to cover it); `scale`: 1 = 40 units wide; `still`: already waiting at `to`.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, clamp, mix } = K, { io } = Capy, TAU = 2 * Math.PI, REST = 4;
  const SAMPLE = { d: 'M34 132C96 132 84 66 142 72S214 118 246 62S300 30 318 32', w: 350, h: 160, from: .085, to: .9 };
  const BODY = 'M-18.5 4C-18.5 -2.6 -11.5 -6.6 -3 -6.3C-3 -9.3 -2.2 -11.3 -.7 -12.6C.9 -14.3 2.8 -15 5 -15H13.2C15.9 -15 17.6 -13.3 17.6 -10.8V-6.6C17.6 -4.2 16 -2.7 13.8 -2.7H12.6C11.5 -2.7 11 -2 11 -1V4Z';
  // the path as points at even steps of its length
  const sample = d => { const P = []; let p = null; for (const [c, ...q] of K.parse(d)) { if (c === 'M') p = q[0]; if (c === 'C') { const [a, b, e] = q; for (let i = 0; i <= 40; i++) { const k = i / 40, l = 1 - k; P.push([0, 1].map(j => l ** 3 * p[j] + 3 * l * l * k * a[j] + 3 * l * k * k * b[j] + k ** 3 * e[j])); } p = e; } }
    const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    return { length: S.at(-1), at: s => { s = clamp(s, 0, S.at(-1)); let a = 0, b = S.length - 1; while (b - a > 1) { const m = (a + b) >> 1; S[m] <= s ? a = m : b = m; } return mix(P[a], P[b], (s - S[a]) / (S[b] - S[a] || 1)); } }; };
  const plan = route => {
    const way = sample(route.d), z = route.scale ?? 1, a = route.from * way.length, b = route.to * way.length, dist = Math.abs(b - a), go = route.still ? 0 : clamp(.9 + dist / z / 62, 1.6, 6.5), START = route.still ? 0 : .55, END = START + go;
    // slow to start, even in the middle, gliding at the end; each stroke of the legs pushes a little
    const ramp = Math.min(.8, go * .35), glide = Math.min(1.3, go * .5), full = dist / (go - ramp / 2 - glide / 2) || 0;
    const run = t => { if (!go) return dist; const u = clamp(t - START, 0, go); const s = u < ramp ? full * u * u / ramp / 2 : u < go - glide ? full * (u - ramp / 2) : dist - full * (go - u) ** 2 / glide / 2; return s; };
    const speed = t => { const u = t - START; return u <= 0 || u >= go ? 0 : u < ramp ? u / ramp : u < go - glide ? 1 : (go - u) / glide; }, stroke = t => speed(t) * Math.sin(TAU * (t - START) / .95);
    const place = t => way.at(a + Math.sign(b - a) * (run(t) + 1.1 * z * stroke(t) * smooth(0, 8 * z, dist)));
    // which way it looks; where the path doubles back it ducks and comes up the other way
    const side = s => { const p = way.at(s - 5 * Math.sign(b - a)), q = way.at(s + 5 * Math.sign(b - a)), dx = q[0] - p[0]; return Math.abs(dx) < 2.2 ? 0 : Math.sign(dx); };
    let face = 0; const turns = []; for (let t = START; t <= END; t += 1 / 30) { const d = side(a + Math.sign(b - a) * run(t)); if (d && !face) face = d; else if (d && d !== face) { face = d; turns.push(t); } } const first = turns.length % 2 ? -face : face || 1;
    // it leans with the line, not all the way, and lies level where it waits
    const slope = t => { const s = run(t), g = [-16, -6, 6, 16].reduce((m, o) => { const p = way.at(a + Math.sign(b - a) * (s + o * z - 4)), q = way.at(a + Math.sign(b - a) * (s + o * z + 4)); return m + Math.atan2(q[1] - p[1], Math.abs(q[0] - p[0]) + 2) / 4; }, 0) * 180 / Math.PI; return clamp(.5 * g, -20, 20) * smooth(0, .8, speed(t)); };
    return { slope, place, speed, stroke, START, END, turns, first, z, duration: END + (route.still ? 0 : .9) + REST, still: route.still };
  };
  const { body: fur, eye, water: w } = Capy.C, swimmer = u => `<g id="${u}-swim"><clipPath id="${u}-air"><rect x="-40" y="-40" width="80" height="41"/></clipPath><g clip-path="url(#${u}-air)"><g id="${u}-float"><path d="${BODY}" fill="${fur}"/><circle id="${u}-ear" cx="-.9" cy="-13.2" r="2.6" fill="${fur}"/><rect id="${u}-eye" x="5.2" width="6" rx="1.2" fill="${eye}"/></g></g><g fill="${w}"><rect id="${u}-bar" y="-.3" height="3" rx="1.5"/><rect id="${u}-wake0" y="-.3" height="3" rx="1.5"/><rect id="${u}-wake1" y="4.6" height="2.6" rx="1.3"/></g></g>`;
  const make = (/** @type {{ d: string, w: number, h: number, from: number, to: number, scale?: number, still?: boolean }} */ route) => { const P = plan(route), { z } = P; return { duration: P.duration, viewBox: `0 0 ${route.w} ${route.h}`,
    markup: swimmer,
    rig: $ => t => {
        const v = P.speed(t), [x, y] = P.place(t); let dir = P.first, duck = 0; for (const T of P.turns) { if (t > T) dir = -dir; duck = Math.max(duck, smooth(T - .34, T - .04, t) * smooth(T + .42, T + .06, t)); }
        const bob = .9 * (1 - Math.cos(TAU * t / 4)) / 2, crouch = P.still ? 0 : track(t, [[.05, 0], [.38, 1, io], [.8, 0, io]]), settle = P.still ? 0 : K.spring(t, P.END - .15, 1.2, .8, 2.4);
        $('swim').setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(dir * z).toFixed(3)} ${z}) rotate(${(P.slope(t) * dir).toFixed(2)})`);
        const nod = P.stroke(t - .12); $('float').setAttribute('transform', `translate(${(-1.2 * crouch).toFixed(2)} ${(-bob + 1.6 * crouch + .55 * nod * v + settle + 21 * duck).toFixed(2)}) rotate(${(-3.2 * v + 1.1 * nod + 2 * crouch).toFixed(2)} -4 0)`);
        const lid = Math.min(...[.35, P.END + 1.6].map(b => track(t, [[b, 1], [b + .1, .15, io], [b + .32, 1, io]]))); $('eye').setAttribute('height', (2.4 * lid).toFixed(2)); $('eye').setAttribute('y', (-9.4 - 1.2 * lid).toFixed(2));
        $('ear').setAttribute('cx', (-.9 - .7 * v).toFixed(2));
        // the line it lies on gets shorter in front as it goes and the wake opens behind; when it stops, the wake catches up and passes
        const set = (n, a, b, o) => { $(n).setAttribute('x', a.toFixed(2)); $(n).setAttribute('width', Math.max(0, b - a).toFixed(2)); $(n).setAttribute('opacity', o.toFixed(3)); }, puff = P.still ? 0 : track(t, [[P.END - .3, 0], [P.END + .3, 1, io], [P.END + 1.6, 0, io]]);
        set('bar', -18.5 - 1.5 * v - .8 * bob, 16.5 - 2 * v + 2.5 * puff + .8 * bob, 1); const q = ((t - P.START) / .95 % 1 + 1) % 1, e = smooth(.1, .6, v);
        set('wake0', -28 - 7 * q, -24 - 3 * q, e * smooth(1, .5, q) * smooth(0, .2, q)); set('wake1', mix(-12, -18, v) + 2 * puff, mix(10, 2, v) + 3 * puff, .6);
      } }; };
  return Object.assign(make(SAMPLE), { of: make });
})();
