// It breathes in, sinks until only ear, eye and brow are out, stays as long as it is told, and comes back up dripping.
import { Capy, K } from "../rig";

export default (() => {
  const { track, flow, smooth, mix, clamp } = K, { C, N } = Capy;
  const BUBBLES = [{ t: 6.8, x: 768, r: 14, hold: 1.1 }, { t: 8.7, x: 780, r: 11, hold: .8 }, { t: 11, x: 766, r: 13, hold: 1 }]; // domes on the surface, by the snout
  const DROPS = [{ t: 16.22, x: 714, r: 11 }, { t: 17.6, x: 690, r: 10 }]; // t: starts to hang; x: along the jaw, in the drawing
  const SWELL = .4, POP = .16, HANG = .55, G = 1500, SEA = 614;
  // a wave born at x0: it bends the surface there by `amp` (+ down), runs outwards and is dead after `life`
  const wave = (x, t, t0, x0, amp, life, len = 300) => { const s = t - t0; if (s <= 0 || s >= life) return 0;
    const d = Math.abs(x - x0), c = len * .7;
    return amp * smooth(0, .22, s) * Math.exp(-3 * s / life) * smooth(life, life * .55, s) * smooth(c * s + len * .3, c * s - len * .3, d) * Math.cos(2 * Math.PI * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
  const pose = t => {
    const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [9.7, 18.95] }), W = p.water.parts;
    p.y += track(t, [[.8, 0], [1.7, -7, 'sine'], [4.8, 241, 'sine'], [5.8, 235, 'sine'], [14.1, 235], [14.75, 241, 'sine'], [18.4, -7, 'sine'], [19.2, 2, 'sine'], [19.9, 0, 'sine']]);
    p.x = track(t, [[1.7, 0], [4.8, -14, 'sine'], [14.8, -14], [18.4, 0, 'sine']]);
    p.breath = track(t, [[.8, 0], [1.7, 3, 'sine'], [3.4, 0, 'sine']]);
    p.head.rot = flow(t, [[1.1, 0], [2.5, -4], [5, 0], [14.3, 0], [15.7, -5], [18.3, 1.5], [19.5, 0]]);
    p.head.y = flow(t, [[1.7, 0], [3, -8], [5.4, 0], [14.8, 0], [15.9, -5], [18.5, 4], [19.7, 0]]);
    p.ear.rot = track(t, [[12.55, 0], [12.7, -10, 'sine'], [12.88, 4, 'sine'], [13.1, 0, 'sine']]);
    p.eye.lid *= track(t, [[1.2, 1], [2.2, .65, 'sine'], [14, .65], [14.4, 1, 'sine']]);
    // ripple-1 is under the snout before the jaw arrives, the others part
    const open = track(t, [[1.5, 0], [3.6, 1, 'sine'], [17.4, 1], [19.9, 0, 'sine']]);
    W['ripple-1'].right = 94 * open; W['dash-3'].x = 74 * open; W['dash-3'].left = 20 * open;
    W['ripple-2'].left = -14 * open; W['ripple-2'].right = 46 * open; W['dash-1'].x = -12 * open; W['dash-2'].x = 32 * open;
    const waves = [[3.4, 715, 7, 2.5], [4.2, 470, 5, 1.7], [16.3, 600, -8, 2.5], [17.9, 470, 4, 2], ...BUBBLES.map(b => [b.t + SWELL + b.hold, b.x, 2.5, 1.2, 160]), ...DROPS.map((d, i) => [land(d, i), d.x, 12.5, 1.1, 200])];
    p.water.wave = x => waves.reduce((s, [t0, x0, a, life, len]) => s + wave(x, t, t0, x0, a, life, len), 0);
    return p;
  };
  const jaw = (d, t) => Capy.mapper(pose(t))([d.x, 461]);
  let from = null; // where, with what speed and when each drop leaves the jaw and lands
  const land = (d, i) => from ? d.t + HANG + from[i].fall : 99;
  from = DROPS.map(d => { const t = d.t + HANG, [x, y] = jaw(d, t), v = (y - jaw(d, t - .01)[1]) / .01, y0 = y + d.r - 3; return { x, y: y0, v, fall: (-v + Math.sqrt(v * v + 2 * G * (SEA - y0))) / G }; });
  // static shapes, moved by transforms: a dome of radius 10 with its skirt under the surface, a drop of radius 10; the lit plane is their right side
  const DOME = ['M-10 0A10 10 0 0 1 10 0V10H-10Z', 'M4 -9.2A10 10 0 0 1 10 0V10H3C6 5 7 -3 4 -9.2Z'], DROP = ['M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 -10 0C-10 -7 -2 -12 0 -20Z', 'M0 -20C2 -12 10 -7 10 0A10 10 0 0 1 2 9.8C6 4 5 -6 0 -20Z'];
  return { duration: 20, phases: { down: [0, 6], under: [6, 14], up: [14, 20] },
    markup: (u, night) => { const many = (list, id, [whole, lit]) => list.map((_, i) => `<g id="${u}-${id}${i}"><path fill="${night ? N.water : C.water}" d="${whole}"/>${night ? `<path fill="${N.warm}" d="${lit}"/>` : ''}</g>`).join('');
      return Capy.markup(u, { back: many(DROPS, 'drop', DROP), front: many(BUBBLES, 'bub', DOME) }, night); },
    rig: ($, night) => { const put = (id, x, y, sx, sy = sx) => $(id).setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`), top = night ? 621 : 607;
      return t => {
        const p = pose(t); Capy.draw($, p, night);
        BUBBLES.forEach((b, i) => { const s = t - b.t, up = track(s, [[0, 0], [SWELL, 1, 'sine']]), pop = track(s, [[SWELL + b.hold, 0], [SWELL + b.hold + POP, 1, 'in2']]), r = b.r / 10;
          put('bub' + i, b.x, top + p.water.wave(b.x), up % 1 || (up && pop < 1) ? r * (.6 + .4 * up + .3 * pop) : 0, r * up * (1 - pop)); });
        DROPS.forEach((d, i) => { const s = t - d.t, o = from[i], f = s - HANG, out = s > 0 && f < o.fall, k = smooth(0, HANG, s), r = d.r / 10;
          const [x, y] = !out ? [o.x, o.y] : f < 0 ? jaw(d, t) : [o.x, o.y + o.v * f + G * f * f / 2];
          put('drop' + i, x - (out ? p.x : 0), (f < 0 && out ? y - d.r + 2 * d.r * k - 3 : y) - (out ? p.y : 0), out ? r * mix(.6, 1, k) : 0); });
      };
    } };
})();
