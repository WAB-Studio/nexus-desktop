// An orange drops on its head, rides there, is let roll down the snout, floats, and the water takes it behind the animal. Coordinates of the drawing.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth } = K, TAU = 2 * Math.PI, D = 16, R = 30, G = 1200, ROLL = 560;
  const LAND = 1.7, DROP = .53, HOLD = [3.2, 7.2], TIP = 7.3, FULL = 9.45, UP = 12.6, DRIFT = [11.75, 14.5], BOW = 12, X0 = 660, TOP = 280.6 - R + 1.5, CORNER = [707, 331], FLOAT = 596;
  // A damped mass: pushed towards `to` from t = 0, with starting speed v. One small overshoot, then rest.
  const settle = (t, to, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t); return to * (1 - e * (Math.cos(q * t) + z * w / q * Math.sin(q * t))) + v / q * e * Math.sin(q * t); };
  const tip = t => track(t, [[TIP, 0], [TIP + .5, -.13, 'sine'], [FULL, 1, 'sine'], [UP, 1], [UP + 1.8, 0, 'sine']]);

  // The way of its centre over the head: flat, then round the corner of the snout. a = angle of the surface there.
  const FLAT = CORNER[0] - X0, Q = CORNER[1] - TOP;
  const way = s => { if (s <= FLAT) return { p: [X0 + s, TOP], a: 0 }; const a = (s - FLAT) / Q; return { p: [CORNER[0] + Q * Math.sin(a), CORNER[1] - Q * Math.cos(a)], a }; };
  // It rolls by its weight down the slope, until the snout is too steep to hold it.
  // Past .6 of slope it slips: its turning no longer grows, so the leaf, which starts behind, never gets under it.
  const dt = 1 / 240, S = []; let OFF = 0;
  for (let t = TIP + .5, s = 0, v = 0, w = 0, turn = 0; t < D; t += dt) { const a = way(s).a + BOW * tip(t) * Math.PI / 180; S.push([s, turn]); if (a > 1.47) { OFF = t; break; } if (a > .025 || v) { v += (ROLL * 5 / 7 * Math.sin(a) - .5 * v) * dt; s += v * dt; if (a < .6) w = v / R; turn += w * dt; } }
  const rolled = t => { const k = Math.min(Math.max(0, (t - TIP - .5) / dt), S.length - 1), i = Math.floor(k); return K.mix(S[i], S[i + 1] ?? S[i], k - i); };
  const rock = t => settle(t - LAND - .2, 0, 22, 7, .45); // the small rolling back and forth when it lands
  const hop = t => { const u = t - LAND; return Math.max(0, u * (120 - G * u / 2)); };
  // The throat stays over the chest when the head bows: no dent under the jaw.
  const throat = p => { const f = Capy.local({ ...p, map: null }); return (q, w) => { const m = f(q, w); if (w === undefined) m[0] += (q[0] - m[0]) * smooth(600, 645, q[0]) * smooth(725, 664, q[0]) * smooth(430, 462, q[1]); return m; }; };

  const pose = t => {
    const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [15.1] }), k = tip(t), on = t - LAND, off = t - OFF;
    p.y += settle(on - .07, 6, 0, 5.5, .5) - settle(off - .1, 6, 0, 4, .6);
    const look = track(t, [[.75, 0], [1.3, 1, 'sine'], [LAND, 1], [LAND + .7, 0, 'sine']]);
    p.head.rot = -3 * track(t, [[.9, 0], [1.55, 1, 'sine']]) + settle(on, 3, 14, 8, .5) + BOW * k - settle(off, 0, 9, 5, .5);
    p.head.y = settle(on, 3, 140, 9, .55) - settle(off, 3, 0, 5, .6) + 14 * k;
    p.head.x = -14 * k; p.x = -40 * k;
    const down = track(t, [[TIP - .1, 0], [TIP + .4, 1, 'sine'], [UP + .5, 1], [UP + 1.5, 0, 'sine']]), follow = track(t, [[DRIFT[0] + .3, 0], [UP + .6, 1, 'sine'], [UP + 1.6, 0, 'sine']]);
    p.eye.y = -11 * look + 7 * down; p.eye.x = 5 * look + 11 * down - 12 * follow;
    p.eye.lid = Math.min(p.eye.lid, track(t, [[LAND, 1], [LAND + .12, .3, 'out2'], [LAND + .25, .3], [LAND + .75, 1, 'sine']]), track(t, [[4.6, 1], [5.1, .1, 'sine'], [5.45, .1], [6.1, 1, 'sine']]));
    p.map = throat(p); return p;
  };

  const ride = t => { const [s, turn] = rolled(t), r = rock(t), w = way(s + r), p = pose(t); return { c: Capy.mapper(p)([w.p[0], w.p[1] - hop(t)], 1), turn: (turn + r / R) * 180 / Math.PI + p.head.rot }; };
  // In the air it keeps the speed it had; in the water it dives, comes up and floats with the leaf on top.
  const e = .004, A = ride(OFF - e), B = ride(OFF), V = [(B.c[0] - A.c[0]) / e, (B.c[1] - A.c[1]) / e], W = (B.turn - A.turn) / e;
  const air = d => ({ c: [B.c[0] + V[0] * .15 * (1 - Math.exp(-d / .15)), B.c[1] + V[1] * d + G * d * d / 2], turn: B.turn + W * d });
  const HIT = OFF + (-V[1] + Math.sqrt(V[1] ** 2 + 2 * G * (608 - R - B.c[1]))) / G, H = air(HIT - OFF), UPRIGHT = Math.ceil(H.turn / 360) * 360 + 6;
  const fall = t => { const d = t - LAND + DROP, y = ride(LAND).c[1] - G * (DROP * DROP - d * d) / 2; return { c: [ride(LAND).c[0], y], turn: -3 }; };
  const float = t => { const d = t - HIT; return { c: [H.c[0] + (604 - H.c[0]) * track(t, [[DRIFT[0], 0], [DRIFT[1], 1, 'sine']]), H.c[1] + settle(d, FLOAT - H.c[1], 420, 6.5, .45)], turn: UPRIGHT + (H.turn - UPRIGHT) * Math.exp(-4 * d) }; };
  // Hidden behind the animal it goes back to where it starts, unseen.
  const orange = t => { if (t >= DRIFT[1] + .1) { const a = float(DRIFT[1] + .1), b = fall(LAND - DROP), k = smooth(DRIFT[1] + .3, D - .3, t); return { c: K.mix(a.c, b.c, k), turn: K.mix(a.turn, b.turn, k), show: 0 }; } return { show: t > LAND - DROP ? 1 : 0, ...(t < LAND ? fall(Math.max(t, LAND - DROP)) : t < OFF ? ride(t) : t < HIT ? air(t - OFF) : float(t)) }; };
  const WX = H.c[0];

  // A wave that leaves x0 at t0, travels out and dies.
  const ring = (x, t, x0, t0, a, T, c) => { const d = Math.hypot(x - x0, 50) - 50, u = t - t0 - d / c; return u <= 0 ? 0 : a * Math.sin(TAU * u / T) * Math.exp(-u / (T * .6)) * smooth(0, T * .3, u) / (1 + d / 260); };
  const LEAF = 'M2-24C2-40-10-48-30-45C-28-30-16-20 2-24Z', LIT = `M4-29.7A${R} ${R} 0 1 1-8 28.9C14 20 18-10 4-29.7Z`;
  return {
    duration: D, phases: { arrive: [0, HOLD[0]], ride: HOLD, leave: [HOLD[1], D] },
    // The orange is behind the animal: it rests on the head's edge, and can later pass behind the chest.
    markup: (u, night) => Capy.markup(u, { back: `<g id="${u}-orange"><circle r="${R}" fill="${night ? '#a9581f' : '#ee8a2a'}"/>${night ? `<path d="${LIT}" fill="#f6a544"/>` : ''}<path id="${u}-leaf" d="${LEAF}" fill="${night ? '#3c7a62' : Capy.C.water}"/></g>` }, night),
    rig: ($, night) => t => {
      const p = pose(t), o = orange(t), w = p.water, d3 = w.parts['dash-3'];
      w.wave = x => (ring(x, t, 474, LAND + .12, 9, .95, 380) * smooth(3.15, 2.5, t) + ring(x, t, WX, HIT, 15, .8, 360)) * smooth(15, 13.6, t);
      // dash-3 opens under it and stretches along with it until ripple-1 carries it.
      const gone = track(t, [[DRIFT[1] - .9, 1], [DRIFT[1] + .3, 0, 'sine']]), wide = settle(t - HIT, 1, 6, 9, .6) * gone;
      d3.right = 24 * wide; d3.left = -14 * wide - (t < HIT ? 0 : 57 * smooth(WX + 2, WX - 55, t > DRIFT[1] ? 0 : o.c[0]) * gone);
      d3.opacity += (1 - d3.opacity) * track(t, [[HIT - .6, 0], [HIT - .05, 1, 'sine'], [DRIFT[1] - .2, 1], [DRIFT[1] + .9, 0, 'sine']]);
      Capy.draw($, p, night);
      $('orange').setAttribute('transform', `translate(${(o.c[0] - p.x).toFixed(2)} ${(o.c[1] - p.y).toFixed(2)})`); $('orange').setAttribute('opacity', o.show);
      $('leaf').setAttribute('transform', `rotate(${o.turn.toFixed(2)})`);
    },
  };
})();
