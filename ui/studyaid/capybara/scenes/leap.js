// It jumps to the next stone. The stone it sits on is hidden behind it: the view moves on, it crouches, pushes, flies, lands with its weight and sits down over the new one.
import { Capy, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix, clamp, parse, warp, rot } = K, { C, N, bez } = Capy, soft = bez(.37, 0, .63, 1), D = 8;
  const STEP = 540, PAN = 130, FAR = 360, CROUCH = 3.45, OFF = 3.74, AIR = .8, ON = OFF + AIR, G = 1120, X0 = 474; // STEP: from one stone to the next; FAR: how much farther the next place starts, out of sight
  const settle = (t, to, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t); return to * (1 - e * (Math.cos(q * t) + z * w / q * Math.sin(q * t))) + v / q * e * Math.sin(q * t); };
  const hermite = (t, a, b, x0, x1, v0, v1) => { const h = b - a, k = clamp((t - a) / h), k2 = k * k, k3 = k2 * k; return (2 * k3 - 3 * k2 + 1) * x0 + (k3 - 2 * k2 + k) * h * v0 + (3 * k2 - 2 * k3) * x1 + (k3 - k2) * h * v1; };

  // Sitting in the water, and out of it: the same outline with a belly and a rump.
  const SIT = Capy.BODY, LEAP = parse('M527 298C545 286 565 280.6 590 280.6H707C735 280.6 757.2 303 757.2 331V411C757.2 440 737 461 708 461H680C663 461 652 474 648 491C643 522 634 541 594 547C520 564 440 562 376 552C314 542 292 514 306 480C318 448 354 428 396 417C420 411 446 408 468.7 400C469.5 385 480 355 495.5 335.5C473 330 467 304 482.4 289C494.2 277.2 514.6 279.3 523.9 293.1Z', 3);

  // The way of the body, from stone to stone: 0 sitting on the first, STEP on the next.
  const A = [50, -26], B = [STEP - 24, -10], V = [(B[0] - A[0]) / AIR, (B[1] - A[1]) / AIR - G * AIR / 2], DOWN = V[1] + G * AIR;
  const way = t => { const d = t - OFF, e = t - ON;
    if (t < CROUCH) { const k = T(t, [[2.55, 0], [CROUCH - .12, 1, soft]]); return [-14 * k, 30 * k]; }
    if (t < OFF) return [hermite(t, CROUCH, OFF, -14, A[0], 0, V[0]), hermite(t, CROUCH, OFF, 30, A[1], 0, V[1])];
    if (t < ON) return [A[0] + V[0] * d, A[1] + V[1] * d + G * d * d / 2];
    return [B[0] + settle(e, STEP - B[0], V[0], 10, .8), B[1] + settle(e, -B[1], DOWN, 13, .72)]; };
  const view = t => T(t, [[.7, 0], [2.1, PAN, soft], [CROUCH + .08, PAN], [ON + .26, STEP, 'sine']]);
  const leaping = t => T(t, [[CROUCH - .35, 0], [OFF - .03, 1, soft], [ON + .5, 1], [ON + 1.7, 0, soft]]);
  const pitch = t => T(t, [[CROUCH - .6, 0], [CROUCH, 3, soft], [OFF, -13, soft], [OFF + .25, -11], [ON, 9, soft], [ON + .22, 6, soft], [ON + .7, 0, soft], [ON + 1.15, -5, soft], [ON + 1.9, 0, soft]]);
  const sink = (t, i) => i ? settle(t - ON, 0, 110, 9, .5) : settle(t - OFF + .12, 0, 70, 9, .5) + T(t, [[ON - .1, 0], [ON + 1, 110, soft]]); // how far each stone gives; the one it left goes under

  // Legs. A foot holds to its stone, flies with the body, and holds to the next.
  const TOP = 563, foot = (t, b, { stand, air, up, down }) => { const fly = T(t, air), go = smooth(up, up + .16, t), come = smooth(down - .2, down, t), w = [b[0] + fly[0], b[1] + fly[1]];
    const a = [stand, TOP + sink(t, 0)], c = [STEP + stand, TOP + sink(t, 1)]; return mix(mix(a, w, go), c, come); };
  const HIND = { stand: 384, up: OFF - .01, down: ON + .05, air: [[OFF, [292, 612]], [OFF + .2, [262, 590], soft], [OFF + .5, [340, 584], soft], [ON, [392, 590], soft]] };
  const FORE = { stand: 592, up: OFF - .2, down: ON - .01, air: [[OFF - .2, [600, 590]], [OFF + .12, [652, 572], soft], [OFF + .45, [664, 592], soft], [ON, [622, 606], soft]] };
  const limb = (s, e, p, r0, r1) => { const P = k => [0, 1].map(j => (1 - k) ** 2 * s[j] + 2 * k * (1 - k) * e[j] + k * k * p[j]), n = 5, L = [], R = [];
    for (let i = 0; i <= n; i++) { const k = i / n, a = P(Math.max(0, k - .01)), b = P(Math.min(1, k + .01)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], r = mix(r0, r1, smooth(0, .8, k)), c = P(k); L.push([c[0] + u[1] * r, c[1] - u[0] * r]); R.unshift([c[0] - u[1] * r, c[1] + u[0] * r]);
      if (i === n) for (const d of [45, 90, 135]) { const q = d * Math.PI / 180; L.push([c[0] + (u[1] * Math.cos(q) + u[0] * Math.sin(q)) * r, c[1] + (-u[0] * Math.cos(q) + u[1] * Math.sin(q)) * r]); } }
    const pts = [...L, ...R], m = pts.length, Q = i => pts[(i + m) % m], f = v => v.toFixed(2); let d = 'M' + Q(0).map(f).join(' ');
    for (let i = 0; i < m; i++) { const [a, b, c, g] = [Q(i - 1), Q(i), Q(i + 1), Q(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (g[0] - b[0]) / 6, c[1] - (g[1] - b[1]) / 6, c[0], c[1]].map(f).join(' '); }
    return d + 'Z'; };

  // The second set of bars, with as few points as the first.
  const BARS = Object.fromEntries(Capy.PARTS.map(n => { const w = Capy.WATER[n], y = w.path.flatMap(s => s.slice(1).map(q => q[1])), a = Math.min(...y), z = Math.max(...y), r = (z - a) / 2, l = w.left + r, R = w.right - r; return [n, { ...w, path: parse(`M${l} ${a}H${R}A${r} ${r} 0 0 1 ${R} ${z}H${l}A${r} ${r} 0 0 1 ${l} ${a}Z`, R - l > 250 ? 6 : 2) }]; }));
  const wave = (X, t, t0, x0, amp, c = 300) => { const r = Math.max(0, Math.abs(X - x0) - 60), s = t - t0 - r / c; return s <= 0 ? 0 : amp * Math.exp(-r / 300) * smooth(0, .25, s) * Math.exp(-1.9 * s) * Math.sin(2 * Math.PI * 1.05 * s); };
  // Water: two drops run off the feet as it leaves, two jump from the sides of the stone it lands on. [time, x and y in the world, speed, size]
  const DROPS = [[OFF + .06, 380, 578, 150, -60, .8], [OFF + .12, 436, 566, 120, 20, .65], [ON + .05, STEP + 318, 612, -95, -400, 1], [ON + .08, STEP + 640, 612, 80, -340, .8]].map(d => [...d, (-d[4] + Math.sqrt(d[4] ** 2 + 2 * 1500 * (618 - d[2]))) / 1500]), DROP = ['M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 -10 0C-10 -7 -2 -12 0 -20Z', 'M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 2 9.8C6 4 5 -6 0 -20Z'];
  const STONE = 'M-150 40C-152 -8 -132 -40 -84 -40H70C124 -40 152 -10 150 40Z', LIT = 'M70 -40C124 -40 152 -10 150 40H118C122 2 108 -26 70 -40Z';
  return { duration: D, phases: { look: [0, 2.5], jump: [2.5, 5.2], sit: [5.2, D] },
    markup: (u, night) => Capy.markup(u, {
      back: [0, 1].map(i => `<g id="${u}-stone${i}"><path d="${STONE}" fill="${night ? '#1d2c54' : '#8d8a80'}"/>${night ? `<path d="${LIT}" fill="#b8763f"/>` : ''}</g>`).join('') + ['hind', 'fore'].map(n => night ? `<path id="${u}-${n}" fill="${N.warm}"/><clipPath id="${u}-${n}skin"><path id="${u}-${n}cut"/></clipPath><g clip-path="url(#${u}-${n}skin)"><path id="${u}-${n}dark" fill="${N.dark}"/></g>` : `<path id="${u}-${n}" fill="${C.body}"/>`).join('') + DROPS.map((_, i) => `<g id="${u}-drop${i}"><path fill="${night ? '#5f7fb8' : C.water}" d="${DROP[0]}"/>${night ? `<path fill="${N.warm}" d="${DROP[1]}"/>` : ''}</g>`).join(''),
      front: night ? '' : `<g fill="${C.water}">${Capy.PARTS.map(p => `<path id="${u}-far-${p}"/>`).join('')}</g>` }, night),
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [2.05, 6.7] }), h = p.head, b = way(t), cam = view(t), k = leaping(t), a = pitch(t), calm = 1 - T(t, [[2.4, 0], [3.2, 1, soft], [ON + .4, 1], [ON + 1.6, 0, soft]]);
      p.x = b[0] - cam; p.y = p.y * calm + b[1];
      // The head keeps its level while the trunk turns under it, and arrives after it.
      h.rot = -a * .55 + T(t, [[.9, 0], [1.7, -3, soft], [2.5, -3], [CROUCH, 5, soft], [OFF + .05, -3, soft], [OFF + .5, 2, soft], [ON, 0, soft]]) + settle(t - ON - .03, 0, 120, 9, .5);
      h.y = T(t, [[.9, 0], [1.7, -4, soft], [2.5, -4], [CROUCH, 26, soft], [OFF + .04, -6, soft], [ON, 0, soft]]) + settle(t - ON - .03, 0, 330, 9, .55);
      h.x = T(t, [[2.5, 0], [CROUCH, -16, soft], [OFF + .04, 8, soft], [ON, 0, soft]]);
      p.breath = T(t, [[2.4, 0], [CROUCH, 9, soft], [OFF, 0, soft]]) + T(t, [[ON + 1.1, 0], [ON + 2, 4, soft], [ON + 3.1, 0, soft]]);
      p.ear.rot = T(t, [[OFF, 0], [OFF + .2, -9, soft], [ON, -7, soft], [ON + .15, 6, soft], [ON + .7, 0, soft]]);
      p.eye.x = T(t, [[.7, 0], [1.1, 12, soft], [ON + .5, 12], [ON + 1.3, 0, soft]]); p.eye.y = T(t, [[CROUCH, 0], [OFF, 3, soft], [ON, 5, soft], [ON + .8, 0, soft]]);
      p.eye.lid *= T(t, [[ON - .02, 1], [ON + .1, .3, 'out2'], [ON + .3, .3], [ON + .8, 1, soft]]);
      const base = Capy.local(p); p.map = (q, w) => rot(base(q, w), [480, 510], a);
      p.outline = f => warp(SIT.map((s, i) => s.length === 1 ? s : [s[0], ...s.slice(1).map((q, j) => { const r = LEAP[i][j + 1]; return mix(q, r, t < ON ? k : leaping(t + .3 * smooth(560, 330, r[0]))); })]), q => f(q)); // it sits down by the rump, the chest follows
      const world = X => (wave(X, t, OFF - .1, X0, 11) + wave(X, t, ON, X0 + STEP, 17) + wave(X, t, ON + 1.25, X0 + STEP, 6)) * smooth(D, D - 1, t);
      p.water.wave = x => world(x + cam);
      // Each stone has its own water round it; the drawing's bars are the first's, then the second's.
      const late = t > OFF + AIR / 2, seen = [1 - smooth(ON - .1, ON + .35, t), 1], here = {}, far = FAR * (1 - T(t, [[.7, 0], [2.1, 1, soft]]));
      for (const n of Capy.PARTS) { const s = p.water.parts[n], off = i => ({ ...s, x: i * STEP + i * far - cam, opacity: s.opacity * seen[i] * (i === 0 && n === 'dash-3' ? far / FAR : 1) }); here[n] = off(late ? 0 : 1); p.water.parts[n] = off(late ? 1 : 0); }
      const at = Capy.draw($, p, night);
      if (!night) for (const n of Capy.PARTS) { const s = here[n], w = Capy.WATER[n], c = (w.left + w.right) / 2, e = $('far-' + n); e.setAttribute('d', K.str(Capy.waterPath(n, {}, x => p.water.wave(x + s.x), BARS))); e.setAttribute('transform', `translate(${(c + s.x).toFixed(2)} 0) scale(${s.scale.toFixed(4)} 1) translate(${-c} 0)`); e.setAttribute('opacity', s.opacity.toFixed(3)); }
      if (!night) $('cutline').setAttribute('d', $('cutline').getAttribute('d').replace(/^/, 'M-900-900H60V621H-900ZM1000-900H1900V621H1000Z')); // the stones come and go beyond where the water's line cuts
      [0, 1].forEach(i => $('stone' + i).setAttribute('transform', `translate(${(X0 + i * (STEP + far) - cam - p.x).toFixed(2)} ${(621 + sink(t, i) - p.y).toFixed(2)})`));
      DROPS.forEach(([t0, x, y, vx, vy, r, T1], i) => { const u = clamp(t - t0, 0, T1), on = u > 0 && u < T1; $('drop' + i).setAttribute('transform', `translate(${(x + vx * u - cam - p.x).toFixed(2)} ${(y + vy * u + 750 * u * u - p.y).toFixed(2)}) rotate(${(Math.atan2(-vx, Math.abs(vy + 1500 * u) + 200) * 57.3 * (vy + 1500 * u < 0 ? -1 : 1)).toFixed(1)}) scale(${on ? r : 0})`); });
      for (const [n, L, hip, bend] of [['hind', HIND, [386, 508], -24], ['fore', FORE, [600, 520], 14]]) {
        const s = at.local(hip, 0), g = foot(t, [b[0], b[1]], L), q = [g[0] - b[0], g[1] - b[1]], e = [mix(s[0], q[0], .5) + bend, mix(s[1], q[1], .6)], r = (n === 'hind' ? 34 : 31) * smooth(0, .5, k), r1 = 20 * smooth(0, .5, k), d = limb(s, e, q, r, r1);
        $(n).setAttribute('d', d); if (night) { const o = v => [v[0] - 10, v[1] - 3]; $(n + 'cut').setAttribute('d', d); $(n + 'dark').setAttribute('d', limb(o(s), o(e), o(q), r, r1)); }
      }
    } };
})();
