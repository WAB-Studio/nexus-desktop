// It swims in place while the tests wait in the queue: low and level in the water, the head up, one slow stroke of the front paw every 2 s. Made for 64 px: few parts, all big.
import { Capy, K } from "../rig";

export default (() => {
  const T = K.track, { bez, N, C, LINE } = Capy, soft = bez(.37, 0, .63, 1), IN = 4, LOOP = 8, OUT = 4, D = IN + LOOP + OUT, BEAT = 2, LAST = IN + LOOP;
  const swim = t => T(t, [[.5, 0], [2.6, 1, soft], [LAST, 1], [LAST + 2.5, 0, soft]]); // 0 sitting, 1 swimming
  const BACK = [[298, 28], [301, 46], [314, 65], [333, 88], [361, 101], [411, 123], [468, 132]]; // how far each part of the back goes down, so that it ends level
  // the trunk lies down along the surface, the head stays up
  const place = ({ head: h, ear }, s) => (p, v) => { const [x, y] = p, w = v ?? Capy.headness(p); let q = K.rot(p, Capy.EAR, v === undefined ? ear.rot * Capy.earness(p) : 0); q = K.rot(q, Capy.NECK, h.rot * w);
    return [q[0] + h.x * w, q[1] + h.y * w + s * (60 * w + K.flow(x, BACK) * (1 - w))]; };
  // One stroke, k from 0 to 1: out in front of the chest, forward over the water, in, and back under it. From the shoulder, in the scene.
  const PAW = [[0, [44, 84]], [.15, [74, 22]], [.33, [146, -40]], [.5, [212, -28]], [.62, [218, 54]], [.82, [126, 100]], [1, [44, 84]]];
  const paw = k => [0, 1].map(i => { const n = PAW.length - 1, v = j => PAW[((j % n) + n) % n][1][i], at = j => PAW[((j % n) + n) % n][0] + Math.floor(j / n), slope = j => (v(j + 1) - v(j - 1)) / (at(j + 1) - at(j - 1)); let j = 0; while (j < n - 1 && k > PAW[j + 1][0]) j++;
    const h = at(j + 1) - at(j), u = (k - at(j)) / h, a = u * u, b = a * u; return (2 * b - 3 * a + 1) * v(j) + (b - 2 * a + u) * h * slope(j) + (3 * a - 2 * b) * v(j + 1) + (b - a) * h * slope(j + 1); });
  const FIRST = 2, strokes = Array.from({ length: (LAST - FIRST) / BEAT }, (_, i) => FIRST + BEAT * i), DIP = .56 * BEAT;
  return { duration: D, phases: { start: [0, IN], swim: [IN, LAST], stop: [LAST, D] },
    markup: (u, night) => { const arm = (id, c) => `<path id="${u}-${id}" fill="none" stroke="${c}" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"/>`;
      return Capy.markup(u, { worn: night ? arm('arm', N.warm) + arm('shade', N.dark) : arm('arm', C.body) }, night); },
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [8.7] }), s = swim(t), h = p.head, W = p.water.parts, on = t >= FIRST && t < LAST, k = on ? ((t - FIRST) / BEAT) % 1 : 0;
      // the pull takes it a little forward, then the water holds it back
      const surge = strokes.reduce((a, b) => a + T(t - b, [[DIP, 0], [DIP + .6, 1, soft], [DIP + 2, 0, soft]]), 0);
      p.y *= 1 - .6 * s; p.x = -84 * s + 9 * surge; h.rot = -3 * s - 1.5 * surge; p.map = place(p, s);
      const wave = x => strokes.reduce((a, b) => { const r = Math.hypot(x - 745, 30) - 30, u = t - b - DIP - r / 260; return u <= 0 ? a : a + 8 * Math.exp(-r / 150) * K.smooth(0, .2, u) * Math.exp(-2.6 * u) * Math.sin(2 * Math.PI * u); }, 0); p.water.wave = x => wave(x) * K.smooth(D, D - 1.5, t);
      W['ripple-1'].right = 78 * s; W['ripple-1'].left = -14 * s; W['dash-3'].x = 82 * s;
      Capy.draw($, p, night);
      const [x, y] = paw(k), sx = 544 + 9 * surge - p.x, sy = LINE - 4 + 60 * (on ? 0 : 1) - p.y, up = K.clamp((60 - y) / 90), F = (a, b) => `${a.toFixed(1)} ${b.toFixed(1)}`;
      const d = `M${F(sx, sy + 42 - 18 * up)}Q${F(sx + x * .45, sy + Math.min(24, y) - 34 * up)} ${F(sx + x, sy + y)}`; $('arm').setAttribute('d', d);
      if (night) { $('shade').setAttribute('d', d); $('shade').setAttribute('transform', 'translate(-9 5)'); }
    } };
})();
