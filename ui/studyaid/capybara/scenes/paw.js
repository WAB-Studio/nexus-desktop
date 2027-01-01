// It tries the water with a paw: looks, hovers, dips the tip, snatches it back at the cold, lets it drip, tries again and likes it.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix } = K, { C, N, bez } = Capy, soft = bez(.37, 0, .63, 1), quick = bez(.16, 0, .3, 1), D = 10, G = 1500;
  const DIP = 3, PULL = 3.12, IN = 5.55, OUT = 7.45, AT = 736;
  // A tapered limb round a curve: shoulder s, elbow e, paw p. The paw is a little wider than the wrist.
  const limb = (s, e, p) => {
    const P = k => [(1 - k) ** 2 * s[0] + 2 * k * (1 - k) * e[0] + k * k * p[0], (1 - k) ** 2 * s[1] + 2 * k * (1 - k) * e[1] + k * k * p[1]], n = 7, L = [], R = [];
    for (let i = 0; i <= n; i++) { const k = i / n, a = P(Math.max(0, k - .01)), b = P(Math.min(1, k + .01)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], r = 36 - 13 * smooth(0, .7, k) + 3.5 * smooth(.72, 1, k), c = P(k); L.push([c[0] + u[1] * r, c[1] - u[0] * r]); R.unshift([c[0] - u[1] * r, c[1] + u[0] * r]);
      if (i === n) for (const d of [45, 90, 135]) { const q = d * Math.PI / 180; L.push([c[0] + (u[1] * Math.cos(q) + u[0] * Math.sin(q)) * r, c[1] + (-u[0] * Math.cos(q) + u[1] * Math.sin(q)) * r]); } }
    const pts = [...L, ...R], m = pts.length, Q = i => pts[(i + m) % m], f = v => v.toFixed(2); let d = 'M' + Q(0).map(f).join(' ');
    for (let i = 0; i < m; i++) { const [a, b, c, g] = [Q(i - 1), Q(i), Q(i + 1), Q(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (g[0] - b[0]) / 6, c[1] - (g[1] - b[1]) / 6, c[0], c[1]].map(f).join(' '); }
    return d + 'Z';
  };
  const throat = p => { const f = Capy.local({ ...p, map: null }); return (q, w) => { const m = f(q, w); if (w === undefined) m[0] += (q[0] - m[0]) * smooth(600, 645, q[0]) * smooth(725, 664, q[0]) * smooth(430, 462, q[1]); return m; }; };
  const ring = (x, t, t0, amp) => { const r = Math.abs(x - AT), s = t - t0 - r / 230; return s <= 0 ? 0 : amp * Math.exp(-r / 240) * smooth(0, .3, s) * Math.exp(-1.8 * s) * Math.sin(2 * Math.PI * .95 * s); };
  const LID = K.parse(DRAWING.eye, 2);
  // The paw in the scene.
  const paw = t => [T(t, [[1.45, 612], [2.2, AT - 2, 'out2'], [2.55, AT - 4, soft], [DIP, AT, soft], [PULL, AT + 1], [PULL + .34, AT - 24, quick], [4.5, AT - 22], [IN, AT, soft], [6.3, AT - 20, soft], [6.95, AT + 2, soft], [OUT, AT - 10, soft], [7.9, AT - 20, soft], [8.35, 604, 'in2']]),
    T(t, [[1.3, 536], [2.15, 550, soft], [2.55, 560, soft], [DIP, 618, soft], [PULL, 616], [PULL + .34, 520, quick], [3.9, 530, soft], [4.5, 530], [IN, 640, soft], [6.5, 644, soft], [OUT, 640, soft], [7.9, 566, soft], [8.35, 540, soft]])];
  const DROPS = [3.55, 4.15].map(t0 => { const [x, y] = paw(t0 + .4), y0 = y + 34; return { t0, x: x + 4, y0, fall: Math.sqrt(2 * (612 - y0) / G) }; });
  const DROP = ['M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 -10 0C-10 -7 -2 -12 0 -20Z', 'M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 2 9.8C6 4 5 -6 0 -20Z'];
  return { duration: D, phases: { look: [0, 2.55], dip: [2.55, 4.6], like: [4.6, D] },
    markup: (u, night) => Capy.markup(u, { back: DROPS.map((_, i) => `<g id="${u}-drop${i}"><path fill="${night ? '#5f7fb8' : C.water}" d="${DROP[0]}"/>${night ? `<path fill="${N.warm}" d="${DROP[1]}"/>` : ''}</g>`).join('')
      + (night ? `<clipPath id="${u}-pawskin"><path id="${u}-pawcut"/></clipPath><path id="${u}-paw" fill="${N.warm}"/><g clip-path="url(#${u}-pawskin)"><path id="${u}-pawdark" fill="${N.dark}"/></g>` : `<path id="${u}-paw" fill="${C.body}"/>`) }, night),
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 5, ripple: 5, blinks: [1.7, 9.1] }), h = p.head, W = p.water.parts;
      h.rot = T(t, [[.5, 0], [1.5, 7, soft], [2.5, 8.5, soft], [PULL, 9.5, soft], [PULL + .4, -9, quick], [3.9, -7, soft], [4.4, -3, soft], [5.5, 8, soft], [6.4, -4, soft], [7.4, -4], [8.9, 0, soft]]);
      h.y = T(t, [[.5, 0], [1.5, 9, soft], [PULL, 15, soft], [PULL + .4, -13, quick], [3.9, -9, soft], [4.4, -5, soft], [5.5, 12, soft], [6.4, 2, soft], [7.4, 2], [8.9, 0, soft]]);
      h.x = -1.1 * Math.max(0, h.rot);
      p.ear.rot = T(t, [[PULL - .03, 0], [PULL + .16, -8, quick], [4.4, 0, soft]]);
      p.x = T(t, [[1.2, 0], [2.4, 5, soft], [PULL + .04, 7, soft], [PULL + .5, -22, quick], [3.9, -20], [4.9, 0, soft]]) + (t > 3.5 && t < 3.95 ? 5 * Math.sin((t - 3.5) / .45 * 6 * Math.PI) * Math.sin((t - 3.5) / .45 * Math.PI) : 0); /* one shiver */ p.y += T(t, [[5.3, 0], [6.5, 15, soft], [7.5, 15], [9, 0, soft]]) + T(t, [[PULL + .05, 0], [PULL + .4, -5, quick], [4.5, 0, soft]]);
      p.breath = T(t, [[5.6, 0], [6.6, 10, soft], [7.8, 0, soft]]);
      p.eye.x = T(t, [[.4, 0], [1, 9, soft], [8, 9], [8.8, 0, soft]]); p.eye.y = T(t, [[.4, 0], [1, 6, soft], [PULL, 6], [PULL + .2, 1, quick], [4.4, 5, soft], [7.6, 5], [8.5, 0, soft]]);
      p.eye.lid *= T(t, [[PULL - .02, 1], [PULL + .1, .25, quick], [3.9, .25], [4.25, 1.2, soft], [4.9, 1, soft], [5.7, 1], [6.3, .3, soft], [7.3, .3], [7.9, 1, soft]]);
      const glad = T(t, [[5.7, 0], [6.3, 7, soft], [7.3, 7], [7.9, 0, soft]]); p.eyePath = f => K.warp(LID, ([x, y]) => f([x + p.eye.x, 331.85 + p.eye.y + (y - 331.85) * p.eye.lid - glad * (.6 - ((x - 606.3) / 39) ** 2)], 1)); // content, the shut eye is a soft arch
      p.map = throat(p);
      const open = T(t, [[1.6, 0], [2.7, 1, soft], [7.9, 1], [9.5, 0, soft]]); W['ripple-1'].right = 62 * open; W['dash-3'].x = 50 * open;
      p.water.wave = x => (ring(x, t, DIP - .1, 7) + ring(x, t, IN - .32, 10) + ring(x, t, 6, 4) + ring(x, t, OUT + .1, -6) + DROPS.reduce((s, d) => s + ring(x, t, d.t0 + .4 + d.fall, 4), 0)) * smooth(D, D - 1.2, t);
      Capy.draw($, p, night);
      const [X, Y] = paw(t), a = [X - p.x, Y - p.y], s = [572, 524], e = [mix(s[0], a[0], .66), 506 + (a[1] - 556) * .16 + 74 * T(t, [[PULL, 0], [PULL + .36, 1, quick], [4.4, 1], [5.1, 0, soft]])], d = limb(s, e, a); $('paw').setAttribute('d', d);
      if (night) { $('pawcut').setAttribute('d', d); const o = q => [q[0] - 11, q[1] - 5]; $('pawdark').setAttribute('d', limb(o(s), o(e), o(a))); }
      DROPS.forEach((d, i) => { const u = t - d.t0, f = u - .4, on = u > 0 && f < d.fall, c = f < 0 ? paw(t) : [d.x - 4, d.y0 - 34]; const k = smooth(0, .4, u); $('drop' + i).setAttribute('transform', `translate(${((on ? c[0] + 4 : d.x) - p.x).toFixed(2)} ${((f < 0 && on ? c[1] + 20 + 14 * k : d.y0 + (on ? G * f * f / 2 : 0)) - p.y).toFixed(2)}) scale(${on ? (.9 * mix(.4, 1, k)).toFixed(3) : 0})`); });
    } };
})();
