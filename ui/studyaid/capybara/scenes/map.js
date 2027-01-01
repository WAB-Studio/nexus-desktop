// It takes out a map and does not understand it; it turns it round with one paw, in two strokes, looks again, and puts it away.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io, C, N } = Capy, D = 12, CX = 718, CY = 541, MW = 134, MH = 100, R = 60, GRIP = [217, 127], ONE = [4.2, 5.05], TWO = [5.6, 6.45], ROOM = -88;
  // a wave born at x0 at t0: it bends the surface there by `amp` (+ down), runs outwards and is dead after `life`
  const wave = (x, t, t0, x0, amp, life = 1.8, len = 260) => { const s = t - t0; if (s <= 0 || s >= life) return 0;
    const d = Math.abs(x - x0), c = len * .7;
    return amp * smooth(0, .22, s) * Math.exp(-3 * s / life) * smooth(life, life * .55, s) * smooth(c * s + len * .3, c * s - len * .3, d) * Math.cos(2 * Math.PI * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
  const turn = t => track(t, [[ONE[0] - .25, 0], [ONE[0], -4, 'sine'], [ONE[1], 92, 'sine'], [ONE[1] + .25, 90, 'sine'], [TWO[0], 90], [TWO[1], 183, 'sine'], [TWO[1] + .3, 180, 'sine']]);
  const out = t => track(t, [[1, 0], [2.2, 1, 'sine'], [8.9, 1], [10.1, 0, 'sine']]);
  // angle of the paw round the middle of the map, 180 is its left; off = lifted from the paper while it goes back for the second stroke
  const paw = t => track(t, [[ONE[0] - .25, GRIP[0]], [ONE[0], GRIP[0] + 4, 'sine'], [ONE[1], GRIP[1] - 2, 'sine'], [ONE[1] + .08, GRIP[1] - 2], [TWO[0], GRIP[0], 'sine'], [TWO[1], GRIP[1] - 3, 'sine'], [TWO[1] + .15, GRIP[1] - 3], [7.2, GRIP[0], 'sine']]);
  const off = t => Math.max(...[[ONE[1] + .05, TWO[0]], [TWO[1] + .1, 7.2]].map(([a, b]) => smooth(a, a + .2, t) * smooth(b, b - .2, t)));
  // an arm: thick where it leaves the body, a soft elbow, and a round paw
  const arm = ([x0, y0], [x1, y1], w, sag) => { const n = v => v.toFixed(2), B = k => { const q = 1 - k, mx = mix(x0, x1, .55), my = mix(y0, y1, .55) + sag; return [q * q * x0 + 2 * q * k * mx + k * k * x1, q * q * y0 + 2 * q * k * my + k * k * y1]; }, side = (k, d) => { const [x, y] = B(k), [a, b] = B(k + .01), L = Math.hypot(a - x, b - y), r = d * (k > .9 ? w * 1.18 : w * (1.9 - 1.1 * k)); return [x - (b - y) / L * r, y + (a - x) / L * r]; };
    const S = d => [0, .3, .6, .82, .98].map(k => side(k, d)), A = S(1), Z = S(-1).reverse(), r = w * 1.18, run = P => P.slice(1).map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[i], e = P[Math.min(P.length - 1, i + 2)]; return 'C' + [b[0] + (p[0] - a[0]) / 6, b[1] + (p[1] - a[1]) / 6, p[0] - (e[0] - b[0]) / 6, p[1] - (e[1] - b[1]) / 6, p[0], p[1]].map(n).join(' '); }).join('');
    return `M${n(A[0][0])} ${n(A[0][1])}${run(A)}A${n(r)} ${n(r)} 0 1 0 ${n(Z[0][0])} ${n(Z[0][1])}${run(Z)}Z`; };
  const sheet = (u, c) => `<rect x="${-MW / 2}" y="${-MH / 2}" width="${MW}" height="${MH}" rx="8" fill="${c.paper}"/>`;
  const drawn = c => `<path fill="${c.hill}" d="M26 32L4 -4Q0 -10 -4 -4L-26 32Q-28 36 -23 36H23Q28 36 26 32Z" transform="translate(-22 -2) rotate(180)"/><path fill="none" stroke="${c.way}" stroke-width="7" stroke-linecap="round" stroke-dasharray="11 13" d="M-50 30C-20 34 2 30 14 14S34 -4 40 -12"/><path fill="none" stroke="${c.way}" stroke-width="8" stroke-linecap="round" d="M32 -34L48 -18M48 -34L32 -18"/>`;
  return { duration: D, phases: { takes: [0, 2.4], turns: [2.4, 6.8], again: [6.8, 8.9], away: [8.9, D] },
    markup: (u, night) => { const day = { paper: '#e3cf9f', hill: '#6aa468', way: '#c9563a' }, dim = { paper: '#a5866a', hill: '#2f5a58', way: '#7d2f2c' }, lit = { paper: '#efbb72', hill: '#6f9c5c', way: '#c9563a' }, skin = night ? N.dark : C.body;
      return Capy.markup(u, { back: `${night ? `<clipPath id="${u}-side"><path d="M26 -120H200V120H8C22 60 32 -40 26 -120Z"/></clipPath>` : ''}<path id="${u}-hold" fill="${skin}"/><g id="${u}-map"><g id="${u}-turn">${sheet(u, night ? dim : day)}${drawn(night ? dim : day)}</g>${night ? `<g clip-path="url(#${u}-side)"><g id="${u}-lit">${sheet(u, lit)}${drawn(lit)}</g></g>` : ''}</g><path id="${u}-paw" fill="${skin}"/>` }, night); },
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [] }), s = k => track(t, k), o = out(t), a = turn(t);
      const blink = b => track(t, [[b, 0], [b + .2, 1, io], [b + .3, 1], [b + .6, 0, io]]); p.eye.lid = 1 - .9 * Math.max(blink(3.3), blink(7.5), blink(10.9));
      p.x = ROOM * s([[.8, 0], [2.3, 1, 'sine'], [9.1, 1], [11, 0, 'sine']]);
      p.eye.x = s([[.9, 0], [1.3, 10, io], [9.3, 10], [10, 0, io]]); p.eye.y = s([[.9, 0], [1.3, 12, io], [9.3, 12], [10, 0, io]]);
      p.head.rot = s([[1.3, 0], [2.4, 8, 'sine'], [2.7, 8], [3.6, 13, 'sine'], [3.95, 13], [4.7, 6, 'sine'], [6.4, 6], [7.2, 11, 'sine'], [8.1, 11], [8.45, 14, 'sine'], [8.9, 9, 'sine'], [10.6, 0, 'sine']]);
      p.head.y = s([[1.3, 0], [2.4, 4, 'sine'], [6.4, 4], [7.2, 10, 'sine'], [8.9, 8, 'sine'], [10.6, 0, 'sine']]); p.head.x = s([[6.5, 0], [7.2, 8, 'sine'], [8.9, 8], [10.2, 0, 'sine']]) - 10 * smooth(1.3, 2.4, t) * smooth(10.6, 9, t);
      p.ear.rot = s([[6.6, 0], [6.78, -12, io], [8.4, -12], [9, 0, io]]);
      p.water.parts['ripple-1'].left = .6 * p.x;
      p.water.wave = x => wave(x, t, 1.5, 620, 5, 1.8) + wave(x, t, ONE[0] + .4, 660, 3, 1.4) + wave(x, t, TWO[0] + .4, 660, 3, 1.4) + wave(x, t, 9.4, 620, 5, 1.8);
      Capy.draw($, p, night);
      const m = [mix(545, CX - p.x, o), CY - p.y * .7 + 16 * (1 - o)], g = paw(t) * Math.PI / 180, r = R + 13 * off(t), at = [m[0] + Math.cos(g) * r, m[1] - Math.sin(g) * r]; // in the floating group
      $('map').setAttribute('transform', `translate(${m[0].toFixed(2)} ${m[1].toFixed(2)}) rotate(${(-14 * (1 - o)).toFixed(2)})`);
      for (const n of night ? ['turn', 'lit'] : ['turn']) $(n).setAttribute('transform', `rotate(${a.toFixed(2)})`);
      $('hold').setAttribute('d', arm([m[0] - 190, 575], [m[0] - 20, m[1] + 16], 17, 10)); $('paw').setAttribute('d', arm([Math.min(at[0] - 90, 590), 566], at, 16, 18));
    } };
})();
