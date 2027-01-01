// It hides behind the reeds, only its eye between them, for as long as it is told (`hide`). It comes up, its head and back push the reeds apart, they bend over and go under, and it is there.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io, C, N } = Capy, HIDE = 12, D = HIDE + 6;
  // a wave born at x0 at t0: it bends the surface there by `amp` (+ down), runs outwards and is dead after `life`
  const wave = (x, t, t0, x0, amp, life = 1.8, len = 260) => { const s = t - t0; if (s <= 0 || s >= life) return 0;
    const d = Math.abs(x - x0), c = len * .7;
    return amp * smooth(0, .22, s) * Math.exp(-3 * s / life) * smooth(life, life * .55, s) * smooth(c * s + len * .3, c * s - len * .3, d) * Math.cos(2 * Math.PI * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
  // [x of the root, length, half width, lean at rest, when it is pushed, 1 if it carries a cattail]
  const REEDS = [[704, 205, 19, .07, 1.95, 0], [655, 290, 8, .05, 1.8, 1], [462, 265, 18, -.07, 1.75, 0], [596, 215, 17, -.05, 1.6, 0], [420, 300, 8, -.09, 2.1, 1], [512, 195, 18, .05, 1.5, 0], [378, 190, 16, -.13, 2.35, 0], [668, 165, 17, .0, 1.7, 0], [736, 150, 15, .08, 2.15, 0]];
  const ROOT = 650, n2 = v => v.toFixed(1);
  const closed = pts => { const n = pts.length, P = i => pts[(i + n) % n]; let d = 'M' + P(0).map(n2).join(' '); for (let i = 0; i < n; i++) { const [a, b, c, e] = [P(i - 1), P(i), P(i + 1), P(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(n2).join(' '); } return d + 'Z'; };
  // The middle of the stalk: it leaves the root at angle a and bends by b towards the tip.
  const spine = (x, y, L, a, b) => { const out = [[x, y, a]]; let X = x, Y = y; for (let i = 1; i <= 24; i++) { const s = (i - .5) / 24, g = a + b * s * s; X += Math.sin(g) * L / 24; Y -= Math.cos(g) * L / 24; out.push([X, Y, a + b * (i / 24) ** 2]); } return out; };
  const blade = (sp, w) => { const at = [0, 6, 12, 18], side = k => at.map(i => { const [x, y, g] = sp[i], r = w * (i ? 1 - .45 * (i / 24) ** 2 : .8); return [x + Math.cos(g) * r * k, y + Math.sin(g) * r * k]; }); return closed([...side(-1), sp[24].slice(0, 2), ...side(1).reverse()]); };
  const head = (sp, w) => { const a = sp[16], b = sp[22], r = w * 1.7, g = Math.atan2(b[0] - a[0], a[1] - b[1]), c = Math.cos(g) * r, s = Math.sin(g) * r, p = (q, k, e) => [q[0] + c * k + s * e, q[1] + s * k - c * e]; return closed([p(a, -1, 0), p(b, -1, 0), p(b, -.6, .8), p(b, .6, .8), p(b, 1, 0), p(a, 1, 0), p(a, .6, -.8), p(a, -.6, -.8)]); };
  const tone = (night, i) => night ? (i % 2 ? '#1d4450' : '#285a5c') : (i % 2 ? '#4f8a56' : '#6aa468');
  return { duration: D, phases: { hide: [0, HIDE], out: [HIDE, D] },
    markup: (u, night) => Capy.markup(u, { front: `<g ${night ? '' : `clip-path="url(#${u}-cut)"`}>${REEDS.map((r, i) => `<path id="${u}-reed${i}" fill="${tone(night, i)}"/>${r[5] ? `<path id="${u}-cat${i}" fill="${night ? '#5a3326' : '#7c4b28'}"/>` : ''}`).join('')}</g>` }, night),
    rig: ($, night) => now => {
      const t = Math.max(0, now - HIDE), p = Capy.idle(now, { bob: 6, ripple: 6, blinks: [4.75, 9, 17.2] });
      p.y += track(t, [[0, 228], [1.1, 228], [1.5, 236, 'sine'], [4.1, -9, 'sine'], [4.9, 2, 'sine'], [5.6, 0, 'sine']]);
      p.head.rot = track(t, [[1.3, 0], [2.3, -5, 'sine'], [3.9, 1.5, 'sine'], [5, 0, 'sine']]); p.head.y = track(t, [[3.4, 0], [4.3, 4, 'sine'], [5.3, 0, 'sine']]);
      p.ear.rot = track(now, [[4.3, 0], [4.45, -12, io], [4.65, 5, io], [4.9, 0, io]]);
      const wide = track(t, [[0, 1], [4, 1], [5.6, 0, 'sine']]); p.water.parts['ripple-1'].right = 60 * wide; p.water.parts['dash-3'].x = 44 * wide;
      p.water.parts['dash-3'].opacity = mix(p.water.parts['dash-3'].opacity, 1, track(t, [[0, 1], [4.4, 1], [5.8, 0, 'sine']]));
      p.water.wave = x => wave(x, t, 2, 600, -9, 2.4) + wave(x, t, 3.1, 470, 5, 2) + wave(x, t, 3.9, 330, 4, 1.6) + wave(x, t, 4, 740, 4, 1.6);
      Capy.draw($, p, night);
      REEDS.forEach(([x, L, w, lean, go, cat], i) => { const side = x < 590 ? -1 : .62, s = t - go, air = .012 * Math.sin(2 * Math.PI * now / 4 + i) * (1 - smooth(0, .5, s));
        // pushed aside with its tip trailing, it stays a moment against the body, and then slides under
        const push = track(s, [[0, 0], [.95, 1, 'sine'], [1.5, .88, 'sine'], [3.2, 1.05, 'sine']]), drag = track(s, [[0, 0], [.35, -.35, 'sine'], [1.1, .9, 'sine'], [1.6, .55, 'sine'], [3.2, .8, 'sine']]);
        const a = lean + air + side * .36 * push, b = lean * 1.5 + air * 2 + side * drag, low = track(s, [[0, 0], [1, 24, 'sine'], [3.1, 400, 'sine']]);
        const sp = spine(x + side * 30 * push, ROOT + low, L + 20, a, b); $('reed' + i).setAttribute('d', blade(sp, w)); if (cat) $('cat' + i).setAttribute('d', head(sp, w)); });
    } };
})();
