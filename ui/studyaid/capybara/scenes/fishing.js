// The end of the review: it draws the last card out of the water, flicks it over its head into the basket, puts the rod away and rests, content. The basket comes from behind it and goes back there.
import { Capy, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix, rot } = K, { C, N, bez } = Capy, soft = bez(.37, 0, .63, 1), quick = bez(.3, 0, .3, 1), D = 10, G = 1050, TAU = 2 * Math.PI;
  const BACK = 2.62, FREE = 3.02, FROM = [764, 216], BOX = [205, 560], AIR = 1.16, LAND = FREE + AIR, AWAY = [4.35, 5.5], HOME = [7.3, 9.1]; // in the scene
  const VX = (BOX[0] - FROM[0]) / AIR, VY = (BOX[1] - FROM[1]) / AIR - G * AIR / 2;
  const settle = (t, to, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t); return to * (1 - e * (Math.cos(q * t) + z * w / q * Math.sin(q * t))) + v / q * e * Math.sin(q * t); };
  const hermite = (t, a, b, x0, x1, v0, v1) => { const h = b - a, k = K.clamp((t - a) / h), k2 = k * k, k3 = k2 * k; return (2 * k3 - 3 * k2 + 1) * x0 + (k3 - 2 * k2 + k) * h * v0 + (3 * k2 - 2 * k3) * x1 + (k3 - k2) * h * v1; };
  // The rod: where the paw holds it, its angle and how far it is drawn out along itself. It comes from behind the body and goes back there.
  const LONG = 262, rod = t => { const out = T(t, [[.7, 0], [1.95, 1, soft], [AWAY[0], 1], [AWAY[1], 0, soft]]), a = T(t, [[.7, -56], [1.9, -58, soft], [BACK - .28, -58], [BACK, -53, soft], [FREE, -71, quick], [FREE + .22, -75, soft], [FREE + 1, -62, soft], [AWAY[0], -60, soft], [AWAY[1], -56, soft]]), r = a * Math.PI / 180;
    const bend = T(t, [[1.2, 0], [1.9, 12, soft], [BACK, 17, soft], [FREE - .05, 30, soft], [FREE + .1, -14, quick], [FREE + .35, 7, soft], [FREE + .65, 0, soft]]) * out, u = [Math.cos(r), Math.sin(r)], d = (1 - out) * -300;
    const hand = [T(t, [[.7, 590], [1.7, 668, soft], [BACK, 660, soft], [FREE, 672, quick], [AWAY[0], 668, soft], [AWAY[1], 556, soft]]), T(t, [[.7, 604], [1.7, 552, soft], [BACK, 560, soft], [FREE, 540, quick], [FREE + .8, 552, soft], [AWAY[0], 552], [AWAY[1], 606, soft]])], g = [hand[0] + u[0] * d, hand[1] + u[1] * d];
    return { hand, out, butt: [g[0] - u[0] * 40, g[1] - u[1] * 40], mid: [g[0] + u[0] * LONG * .62, g[1] + u[1] * LONG * .62], tip: [g[0] + u[0] * LONG - u[1] * bend, g[1] + u[1] * LONG + u[0] * bend] }; };
  const LINE = 66, sway = t => 7 * Math.exp(-1.6 * Math.max(0, t - 1.7)) * Math.sin(TAU * (t - 1.7) / 1.15) * smooth(1.7, 1.9, t); // the card swings under the tip and calms down
  const hung = t => { const { tip } = rod(t), a = sway(t) * Math.PI / 180; return [tip[0] + Math.sin(a) * LINE, tip[1] + Math.cos(a) * LINE]; };
  const at0 = hung(BACK), card = t => t < BACK ? { c: hung(t), a: -sway(t), air: 0 } : t < FREE ? { c: [hermite(t, BACK, FREE, at0[0], FROM[0], 0, VX), hermite(t, BACK, FREE, at0[1], FROM[1], 0, VY)], a: -42 * ((t - BACK) / (FREE - BACK)) ** 2, air: 0 }
    : { c: [FROM[0] + VX * Math.min(t - FREE, AIR), FROM[1] + VY * Math.min(t - FREE, AIR) + G * Math.min(t - FREE, AIR) ** 2 / 2], a: -42 - 210 * Math.min(t - FREE, AIR) - 84.4 * smooth(.3, AIR, Math.min(t - FREE, AIR)), air: 1 };
  const box = t => T(t, [[.5, 412], [2, BOX[0], soft], [HOME[0], BOX[0]], [HOME[1], 412, soft]]);
  const ring = (x, t, t0, x0, amp) => { const r = Math.abs(x - x0), s = t - t0 - r / 240; return s <= 0 ? 0 : amp * Math.exp(-r / 230) * smooth(0, .28, s) * Math.exp(-1.9 * s) * Math.sin(TAU * .95 * s); };
  const face = (fill, ink) => `<rect x="-24" y="-31" width="48" height="62" rx="7" fill="${fill}"/><path d="M-11-12H11M-11 2H4" stroke="${ink}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
  const limb = (s, e, p, r0, r1) => { const P = k => [0, 1].map(j => (1 - k) ** 2 * s[j] + 2 * k * (1 - k) * e[j] + k * k * p[j]), n = 5, L = [], R = [];
    for (let i = 0; i <= n; i++) { const k = i / n, a = P(Math.max(0, k - .01)), b = P(Math.min(1, k + .01)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], r = mix(r0, r1, k), c = P(k); L.push([c[0] + u[1] * r, c[1] - u[0] * r]); R.unshift([c[0] - u[1] * r, c[1] + u[0] * r]);
      if (i === n) for (const d of [45, 90, 135]) { const q = d * Math.PI / 180; L.push([c[0] + (u[1] * Math.cos(q) + u[0] * Math.sin(q)) * r, c[1] + (-u[0] * Math.cos(q) + u[1] * Math.sin(q)) * r]); } }
    const pts = [...L, ...R], m = pts.length, Q = i => pts[(i + m) % m], f = v => v.toFixed(2); let d = 'M' + Q(0).map(f).join(' ');
    for (let i = 0; i < m; i++) { const [a, b, c, g] = [Q(i - 1), Q(i), Q(i + 1), Q(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (g[0] - b[0]) / 6, c[1] - (g[1] - b[1]) / 6, c[0], c[1]].map(f).join(' '); }
    return d + 'Z'; };
  const DROPS = [1.12, 1.36].map(t0 => { const c = hung(t0 + .35), y = c[1] + 42; return { t0, x: c[0], y, fall: Math.sqrt(2 * (612 - y) / 1500) }; }), DROP = ['M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 -10 0C-10 -7 -2 -12 0 -20Z', 'M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 2 9.8C6 4 5 -6 0 -20Z'];
  return { duration: D, phases: { lift: [0, 2.34], toss: [2.34, AWAY[0]], rest: [AWAY[0], D] },
    markup: (u, night) => { const c = night ? { card: '#c7995a', ink: '#7d5532', dim: '#8d6a45', dink: '#5b402c', wood: N.wood, box: '#54302a', band: '#3d2225', line: N.eye, body: N.dark } : { card: '#e6cd94', ink: '#a98a4f', dim: '#dcc088', dink: '#a98a4f', wood: '#7c4b28', box: '#7c4b28', band: '#5f371c', line: '#5b4a38', body: C.body };
      const held = [[-27, -40, -13], [25, -38, 11], [0, -47, -2]].map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})">${face(c.dim, c.dink)}</g>`).join('');
      return Capy.markup(u, { back: `<path id="${u}-line" stroke="${c.line}" stroke-width="3" fill="none" stroke-linecap="round"/><g id="${u}-basket">${held}<g id="${u}-in">${face(c.card, c.ink)}</g><path d="M-56-26H56L44 44H-44Z" fill="${c.box}" stroke="${c.box}" stroke-width="8" stroke-linejoin="round"/><path d="M-57-8H57L55 4H-55Z" fill="${c.band}"/></g><g id="${u}-card">${face(c.card, c.ink)}</g><path id="${u}-rod" stroke="${c.wood}" stroke-width="9" fill="none" stroke-linecap="round"/>`
        + (night ? `<path id="${u}-paw" fill="${N.warm}"/><clipPath id="${u}-pawskin"><path id="${u}-pawcut"/></clipPath><g clip-path="url(#${u}-pawskin)"><path id="${u}-pawdark" fill="${N.dark}"/></g>` : `<path id="${u}-paw" fill="${C.body}"/>`)
        + DROPS.map((_, i) => `<g id="${u}-drop${i}"><path fill="${night ? '#5f7fb8' : C.water}" d="${DROP[0]}"/>${night ? `<path fill="${N.warm}" d="${DROP[1]}"/>` : ''}</g>`).join('') }, night); },
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 5, ripple: 5, blinks: [2.05, 8.9] }), h = p.head, W = p.water.parts, out = T(t, [[.5, 0], [1.9, 1, soft], [HOME[0], 1], [HOME[1] + .2, 0, soft]]);
      p.x = -46 * out + T(t, [[BACK - .3, 0], [BACK, 6, soft], [FREE + .05, -8, quick], [FREE + .9, 0, soft]]);
      // It follows the card: up, over its head, and hears it land behind.
      h.rot = T(t, [[.6, 0], [1.5, -2, soft], [BACK - .3, -2], [BACK, 3, soft], [FREE + .1, -5, soft], [FREE + .6, 3, soft], [LAND, -3, soft], [LAND + .45, 0, soft], [5.3, 0], [6.1, 4, soft], [7.1, 4], [8.3, 0, soft]]);
      h.y = T(t, [[BACK - .3, 0], [BACK, 9, soft], [FREE + .1, -3, soft], [FREE + .6, 15, soft], [LAND + .3, 0, soft], [5.3, 0], [6.1, 8, soft], [7.1, 8], [8.3, 0, soft]]);
      h.x = -1.1 * Math.max(0, h.rot);
      p.ear.rot = T(t, [[LAND, 0], [LAND + .14, -9, quick], [LAND + .8, 0, soft]]);
      p.eye.x = T(t, [[.5, 0], [1.2, 12, soft], [BACK, 12], [FREE + .2, 4, soft], [LAND - .2, -12, soft], [LAND + .9, -12], [LAND + 1.5, 0, soft]]); p.eye.y = T(t, [[BACK, 0], [FREE + .15, -9, soft], [LAND - .3, -7], [LAND + .5, 0, soft]]);
      p.eye.lid *= T(t, [[5.3, 1], [5.95, .18, soft], [7.05, .18], [7.6, 1, soft]]); p.breath = T(t, [[5.1, 0], [6.3, 9, soft], [7.5, 0, soft]]);
      p.y += T(t, [[5.4, 0], [6.5, 7, soft], [7, 7], [8.3, 0, soft]]);
      W['ripple-1'].left = -80 * out; W['ripple-1'].right = 4 * out; W['ripple-2'].left = -52 * out; W['dash-3'].x = -24 * out;
      const fade = smooth(D, D - 1, t); p.water.wave = x => fade * (ring(x, t, 1.12, 668, 8) + ring(x, t, LAND, BOX[0], 15) + DROPS.reduce((s, d) => s + ring(x, t, d.t0 + .35 + d.fall, d.x, 4), 0));
      Capy.draw($, p, night);
      const S = q => [q[0] - p.x, q[1] - p.y], f = q => q.map(v => v.toFixed(2)).join(' '), r = rod(t), c = card(t), tip = S(r.tip);
      const tug = T(t, [[BACK, 0], [BACK + .1, 1, soft]]), whip = T(t, [[FREE, 20], [FREE + .25, 62, soft]]), sw = t > FREE ? 34 * Math.exp(-2.2 * (t - FREE)) * Math.sin(TAU * (t - FREE) / .9 + 2.4) * Math.PI / 180 : 0;
      const a = c.a * Math.PI / 180, top = t < FREE ? S([c.c[0] + Math.sin(a) * 29, c.c[1] - Math.cos(a) * 29]) : [tip[0] + Math.sin(sw) * whip, tip[1] + Math.cos(sw) * whip], out1 = r.out > .34;
      $('rod').setAttribute('d', `M${f(S(r.butt))}Q${f(S(r.mid))} ${f(tip)}`); $('rod').setAttribute('opacity', out1 ? 1 : 0); $('line').setAttribute('opacity', out1 ? 1 : 0); $('line').setAttribute('d', `M${f(tip)}L${f(top)}`);
      const s = S(c.c); $('card').setAttribute('transform', `translate(${f(s)}) rotate(${c.a.toFixed(2)})`); $('card').setAttribute('opacity', out1 && t < LAND - .05 ? 1 : 0);
      const e = t - LAND + .05, bx = box(t), by = 592 + 3 * Math.sin(TAU * t / 2.5) * out + settle(e, 7, 210, 9, .42) + p.water.wave(bx) * .5, tilt = settle(e, 0, 60, 8, .4) - 3 * T(t, [[.5, 0], [1.2, 1, soft], [2.1, 0, soft]]) + 3 * T(t, [[HOME[0], 0], [HOME[0] + .8, 1, soft], [HOME[1], 0, soft]]);
      $('basket').setAttribute('transform', `translate(${f(S([bx, by]))}) rotate(${tilt.toFixed(2)})`);
      $('in').setAttribute('transform', `translate(${(8 - 2 * smooth(0, .3, e)).toFixed(2)} ${(-58 + settle(e, 14, 120, 12, .7)).toFixed(2)}) rotate(${mix(-9, 6, smooth(0, .3, e)).toFixed(2)})`); $('in').setAttribute('opacity', e >= 0 ? 1 : 0);
      const g = S(r.hand), sh = [574, 528], el = [mix(sh[0], g[0], .6), mix(sh[1], g[1], .5) + 8], d = limb(sh, el, g, 34, 24); $('paw').setAttribute('d', d);
      if (night) { const o = q => [q[0] - 10, q[1] - 4]; $('pawcut').setAttribute('d', d); $('pawdark').setAttribute('d', limb(o(sh), o(el), o(g), 34, 24)); }
      DROPS.forEach((d, i) => { const u = t - d.t0, v = u - .35, on = u > 0 && v < d.fall, k = smooth(0, .35, u), q = v < 0 ? hung(t) : [d.x, 0]; $('drop' + i).setAttribute('transform', `translate(${f(S([on ? q[0] : d.x, v < 0 && on ? q[1] + 30 + 12 * k : d.y + (on ? 750 * v * v : 0)]))}) scale(${on ? (.85 * mix(.4, 1, k)).toFixed(3) : 0})`); });
    } };
})();
