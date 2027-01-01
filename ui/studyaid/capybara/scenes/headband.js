// It ties a headband on: the ribbon goes round the brow, both ends are pulled tight behind, the knot holds and the ends fall. `worn` is the still pose with the headband (t = 4), which also loops.
import { Capy, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix, rot, str, warp, EYE } = { ...K, EYE: Capy.EYE }, { C, N, bez, EAR, NECK } = Capy, soft = bez(.37, 0, .63, 1), quick = bez(.2, 0, .25, 1), TAU = 2 * Math.PI, D = 8;
  const WRAP = [.55, 1.45], PULL = 1.95, SNUG = 2.2, LOOSE = 2.5;
  const DAY = ['#c94f3d', '#a63c2e', '#a63c2e'], NIGHT = ['#8f3436', '#6b2730', '#d9604a']; // band, the end behind and the knot's fold, lit
  const settle = (t, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z); return v / q * Math.exp(-z * w * t) * Math.sin(q * t); };
  // The middle of the ribbon over the head, from the knot at the nape to the front of the brow.
  const WAY = [[484, 342], [500, 325], [524, 309], [556, 300], [610, 297], [690, 297], [772, 299]], KNOT = WAY[0];
  const along = u => { const k = Math.min(u, .9999) * (WAY.length - 1), i = Math.floor(k), f = k - i, P = j => WAY[Math.max(0, Math.min(WAY.length - 1, j))], [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)]; return [0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f * f + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f ** 3)); };
  // A ribbon of even width round a line of points; notch: a cut end.
  const ribbon = (pts, w, notch = 0) => { const L = [], R = [], f = q => q[0].toFixed(2) + ' ' + q[1].toFixed(2), n = pts.length - 1; let u;
    pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; const r = w(i / n); L.push([p[0] + u[1] * r, p[1] - u[0] * r]); R.unshift([p[0] - u[1] * r, p[1] + u[0] * r]); });
    const curve = q => q.slice(1).map((c, i) => { const a = q[Math.max(0, i - 1)], b = q[i], d = q[Math.min(n, i + 2)]; return 'C' + [[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6], c].map(f).join(' '); }).join('');
    const e = pts[n]; return 'M' + f(L[0]) + curve(L) + 'L' + f([e[0] - u[0] * notch, e[1] - u[1] * notch]) + 'L' + f(R[0]) + curve(R) + 'Z'; };
  const limb = (s, e, p, r0, r1) => { const P = k => [0, 1].map(j => (1 - k) ** 2 * s[j] + 2 * k * (1 - k) * e[j] + k * k * p[j]), n = 5, L = [], R = [];
    for (let i = 0; i <= n; i++) { const k = i / n, a = P(Math.max(0, k - .01)), b = P(Math.min(1, k + .01)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], r = mix(r0, r1, k), c = P(k); L.push([c[0] + u[1] * r, c[1] - u[0] * r]); R.unshift([c[0] - u[1] * r, c[1] + u[0] * r]);
      if (i === n) for (const d of [45, 90, 135]) { const q = d * Math.PI / 180; L.push([c[0] + (u[1] * Math.cos(q) + u[0] * Math.sin(q)) * r, c[1] + (-u[0] * Math.cos(q) + u[1] * Math.sin(q)) * r]); } }
    const pts = [...L, ...R], m = pts.length, Q = i => pts[(i + m) % m], f = v => v.toFixed(2); let d = 'M' + Q(0).map(f).join(' ');
    for (let i = 0; i < m; i++) { const [a, b, c, g] = [Q(i - 1), Q(i), Q(i + 1), Q(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (g[0] - b[0]) / 6, c[1] - (g[1] - b[1]) / 6, c[0], c[1]].map(f).join(' '); }
    return d + 'Z'; };
  // One end: each stretch of it copies the stretch before a little later, so it whips and settles by itself. 180 is straight back, 90 straight down.
  const hang = (t, from, len, rest, tight, seed) => { const base = s => T(s, [[WRAP[1] + seed * .25, rest[0] + 30], [PULL, rest[0] + 20, soft], [SNUG, tight, quick], [LOOSE, tight], [LOOSE + .5, rest[0] - 10, 'in2'], [LOOSE + .85, rest[0] + 5, soft], [LOOSE + 1.2, rest[0], soft]]) + 2.5 * Math.sin(TAU * (s - 4) / 4 + seed) - 2.5 * Math.sin(seed);
    const taut = T(t, [[PULL, 0], [SNUG, 1, quick], [LOOSE, 1], [LOOSE + .55, 0, soft]]), n = 5, pts = [from]; for (let i = 0; i < n; i++) { const a = (base(t - i * .07) + (rest[1] - rest[0]) * (i / (n - 1)) * (1 - taut)) * Math.PI / 180, p = pts[i]; pts.push([p[0] + Math.cos(a) * len / n * (1 + .08 * taut), p[1] + Math.sin(a) * len / n * (1 + .08 * taut)]); } return pts; };
  return { duration: D, still: 4, phases: { tie: [0, 4], worn: [4, 8] },
    markup: (u, night) => { const c = night ? NIGHT : DAY, body = night ? N.dark : C.body;
      return Capy.markup(u, { back: `<path id="${u}-paw" fill="${body}"/>`,
        worn: `<path id="${u}-end2" fill="${c[1]}"/><path id="${u}-end1" fill="${c[0]}"/><clipPath id="${u}-headcut"><path id="${u}-headline"/></clipPath><g clip-path="url(#${u}-headcut)"><path id="${u}-band" fill="${c[0]}"/>${night ? `<path id="${u}-bandlit" fill="${c[2]}"/>` : ''}</g><circle id="${u}-earover" r="26.5" fill="${body}"/><path id="${u}-knot" fill="${c[1]}"/>` }, night); },
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [5.9] }), h = p.head, n = t - LOOSE;
      h.rot = T(t, [[.25, 0], [1, 5, soft], [PULL - .1, 4, soft], [SNUG, -3.5, quick], [LOOSE, -3, soft], [LOOSE + .45, 1.5, soft], [3.25, 0, soft], [3.45, 4, soft], [3.95, 0, soft]]);
      h.y = T(t, [[.25, 0], [1, 9, soft], [PULL - .1, 8, soft], [SNUG, -5, quick], [LOOSE, -4, soft], [LOOSE + .45, 3, soft], [3.25, 0, soft], [3.45, 7, soft], [3.95, 0, soft]]);
      h.x = T(t, [[PULL - .05, 0], [SNUG, -9, quick], [LOOSE, -8, soft], [LOOSE + .6, 0, soft]]); p.x = T(t, [[PULL, 0], [SNUG + .1, -5, quick], [LOOSE + .1, -5], [LOOSE + .9, 0, soft]]);
      p.ear.rot = T(t, [[.6, 0], [.85, -7, soft], [PULL, -3, soft], [SNUG, -9, quick], [LOOSE + .2, -6, soft], [LOOSE + .8, 0, soft]]);
      p.breath = T(t, [[LOOSE, 0], [3.1, 5, soft], [3.95, 0, soft]]);
      p.eye.y = T(t, [[.4, 0], [.9, -5, soft], [1.5, -4], [PULL, 0, soft]]); p.eye.y += 3 * smooth(.6, 1.2, t);
      p.eye.lid *= T(t, [[PULL - .05, 1], [SNUG - .02, .16, quick], [LOOSE, .16], [LOOSE + .35, 1, soft]]);
      const tug = (x, s = t - SNUG - Math.abs(x - 474) / 420) => s <= 0 ? 0 : 5 * Math.sin(TAU * s / .95) * Math.exp(-2.2 * s) * smooth(0, .25, s) * smooth(1.7, 1, s); p.water.wave = x => tug(x);
      const at = Capy.draw($, p, night), f = at.local, tied = T(t, [[PULL + .08, 0], [SNUG + .04, 1, quick]]);
      // Round the brow: the end runs forward; loose, it lies a little low, and the pull lifts it into place.
      const run = T(t, [[WRAP[0], 0], [WRAP[1], 1, soft]]), slack = 1 - T(t, [[PULL, 0], [SNUG, 1, quick]]), pts = Array.from({ length: 11 }, (_, i) => { const u = i / 10 * Math.max(run, .001), q = along(u); return f([q[0], q[1] - 9 * slack * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - .6 * Math.sin(5 * u - 4 * run))], 1); });
      $('headline').setAttribute('d', $('body').getAttribute('d')); $('band').setAttribute('d', ribbon(pts, () => 13 * smooth(0, .06, run), 10 * (1 - smooth(.9, 1, run))));
      if (night) $('bandlit').setAttribute('d', str(warp([['M', [738, 270]], ['C', [733, 290], [733, 305], [741, 330]], ['C', [750, 330], [770, 330], [790, 330]], ['C', [790, 310], [790, 290], [790, 270]], ['Z']], q => f([q[0] + (1 - smooth(.93, 1, run)) * 60, q[1]], 1)))), $('bandlit').setAttribute('clip-path', '');
      const ear = f(rot([502, 309], EAR, p.ear.rot), 1); $('earover').setAttribute('cx', ear[0].toFixed(2)); $('earover').setAttribute('cy', ear[1].toFixed(2));
      const k = f([KNOT[0] + 9 * (1 - tied), KNOT[1] - 4 * (1 - tied)], 1), g = s => T(t, [[s, 0], [s + .45, 1, soft]]), w = s => u => 12 * smooth(0, .3, g(s)) * (.72 + .28 * smooth(0, .5, u));
      const one = hang(t, k, 104 * g(WRAP[0] - .15), [150, 112], 176, .4); $('end1').setAttribute('d', ribbon(one, w(WRAP[0] - .15), 11)); $('end2').setAttribute('d', ribbon(hang(t, k, 88 * g(WRAP[1] - .05), [121, 96], 161, 1.1), w(WRAP[1] - .05), 10));
      // Its far paw, from behind the back, holds the end, pulls and lets go.
      const grip = T(t, [[.4, 0], [.85, 1, soft], [LOOSE, 1], [LOOSE + .42, 0, soft]]), a0 = one[3], a1 = [mix(446, a0[0], grip), mix(500, a0[1] + 6, grip)]; $('paw').setAttribute('d', limb([452, 520], [mix(452, 372, grip), mix(510, 424, grip)], a1, 32, 22));
      const r = tied * (1 + .18 * settle(t - SNUG, 9, 9, .5)), a = (h.rot - 32) * Math.PI / 180, K4 = [[-13, -11], [10, -13], [14, 9], [-9, 13]].map(([x, y]) => [k[0] + r * (x * Math.cos(a) - y * Math.sin(a)), k[1] + r * (x * Math.sin(a) + y * Math.cos(a))]), m = (q, v) => mix(q, v, .5).map(z => z.toFixed(2)).join(' ');
      $('knot').setAttribute('d', `M${m(K4[3], K4[0])}` + K4.map((q, i) => `Q${q.map(z => z.toFixed(2)).join(' ')} ${m(q, K4[(i + 1) % 4])}`).join('') + 'Z');
    } };
})();
