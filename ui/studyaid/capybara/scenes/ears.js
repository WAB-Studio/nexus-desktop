// The volume in Settings. Loud: it sinks straight down and lays its head back, until the ear is under the water and only the eye, the brow and the muzzle are out (`cover`); it stays there while it is loud, with a few bubbles (`covered`, can repeat); then it comes up and shakes the ear once (`uncover`). Silent: one long sigh (`sigh`).
// The bob follows the clock when the player gives one (seek(t, clock), 4 s), so that `uncover` may start at any moment of `covered`.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io, N, C } = Capy, D = 24, TAU = 2 * Math.PI;
  const IN = 3, OFF = 11, SIGH = 15; // under, when it starts up, when it breathes in
  const phases = { cover: [0, IN], covered: [IN, OFF], uncover: [OFF, 14.6], sigh: [14.6, 20.6] }, BUBBLES = [{ t: 4, x: 772, r: 19, hold: 1 }, { t: 6.5, x: 784, r: 15, hold: .8 }, { t: 7.6, x: 770, r: 18, hold: 1.1 }], SWELL = .4, POP = .16;
  const pose = (t, clock) => {
    const p = Capy.idle(clock, { bob: 4, ripple: 4, blinks: [] }), W = p.water.parts;
    const down = track(t, [[.2, 0], [.6, -.028, io], [2.55, 1.02, io], [IN, 1, io], [OFF, 1], [OFF + .3, 1.02, io], [OFF + 2.1, -.028, io], [OFF + 2.9, .008, io], [OFF + 3.4, 0, io]]);
    const back = track(t, [[.5, 0], [2.75, 1, io], [OFF + .1, 1], [OFF + 1.9, -.06, io], [OFF + 2.9, 0, io]]); // the head lies back as it goes under
    p.flat = track(t, [[.9, 0], [2, 1, io], [OFF + .35, 1], [OFF + 1.15, 0, io]]);
    p.turn = -86 * p.flat + track(t, [[OFF + 2.15, 0], [OFF + 2.27, 8, io], [OFF + 2.42, -44, io], [OFF + 2.58, 10, io], [OFF + 2.73, -20, io], [OFF + 2.95, 0, io]]);
    const sigh = track(t, [[SIGH, 0], [SIGH + 1.5, 1, io], [SIGH + 1.75, 1], [SIGH + 4, 0, io]]), sink = track(t, [[SIGH + 1.7, 0], [SIGH + 3.5, 1, io], [SIGH + 4, 1], [SIGH + 5.3, 0, io]]);
    p.eye.lid *= Math.min(track(t, [[.15, 1], [.5, .3, io], [2.2, .3], [3, .7, io], [OFF, .7], [OFF + .5, 1, io], [OFF + 2.2, 1], [OFF + 2.38, .12, io], [OFF + 2.75, .12], [OFF + 3.05, 1, io]]), track(t, [[9.4, 1], [9.56, .12, io], [9.9, 1, io]]), track(t, [[SIGH + .6, 1], [SIGH + 1.4, .55, io], [SIGH + 1.9, .55], [SIGH + 2.7, .12, io], [SIGH + 4, .12], [SIGH + 4.7, 1, io]]));
    p.head.rot = -18 * back - 3.5 * sigh + 4 * sink; p.head.x = 28 * back - 4 * sink; p.head.y = -7 * sigh + 20 * sink; p.y = p.y * mix(1, .3, K.clamp(down)) + 251 * down - 5 * sigh + 12 * sink; const swell = 11 * sigh + 5 * track(t, [[.1, 0], [.6, 1, io], [1.6, 0, io]]);
    const f = Capy.local(p);
    p.map = (q, w) => { const m = f(w === undefined ? tuck(q, smooth(0, 6, Math.abs(p.turn))) : q, w); if (w === undefined) { const o = 1 - Capy.headness(q); m[0] += swell * (q[0] - 480) / 180 * o * smooth(720, 560, q[1]); m[1] -= swell * .6 * o * smooth(600, 440, q[1]); if (p.head.rot > 0) m[0] += (q[0] - m[0]) * smooth(600, 645, q[0]) * smooth(725, 664, q[0]) * smooth(430, 462, q[1]); } return m; };
    // the water opens round it, and answers when the jaw goes in and comes out
    const open = track(t, [[.8, 0], [2.4, 1, io], [OFF + .6, 1], [OFF + 3, 0, io]]); W['ripple-1'].right = 94 * open; W['dash-3'].x = 74 * open; W['dash-3'].left = 20 * open; W['ripple-2'].right = 46 * open; W['ripple-2'].left = -10 * open; W['dash-1'].x = -10 * open; W['dash-2'].x = 24 * open;
    const wave = (x, t0, x0, a, last) => { const s = t - t0 - Math.abs(x - x0) / 360; return s <= 0 ? 0 : a * Math.sin(TAU * s / 1.1) * Math.exp(-1.9 * s) * smooth(0, .3, s) * smooth(last, last - .8, t); };
    p.water.wave = x => wave(x, 1.35, 700, 6, IN + .9) + wave(x, OFF + .7, 640, -6, 14.6) + wave(x, SIGH + 2.2, 600, 3, D) + BUBBLES.reduce((n, b) => n + wave(x, b.t + SWELL + b.hold, b.x, 2, b.t + 3.2), 0);
    return p;
  };
  // The ear as a round shape of its own, so that it turns on its root without bending the head: the body's own ear goes in under it. Same place and size when it is still.
  const ROOT = [521, 326], tuck = (q, c) => { const dx = q[0] - 495.5, dy = q[1] - 335.5, a = dx * .643 - dy * .766, d = -dx * .766 - dy * .643; return c && a > -14 && a < 64 && d > 0 && d < 60 ? [q[0] + .766 * d * c, q[1] + .643 * d * c] : q; }, earAt = (f, turn) => f(K.rot([503, 309], ROOT, turn), 1);
  return { duration: D, phases,
    markup: (u, night) => Capy.markup(u, { worn: `<circle id="${u}-ear" r="27.5" fill="${night ? N.dark : C.body}"/>`, front: BUBBLES.map((_, i) => `<g id="${u}-bub${i}"><path fill="${night ? N.water : C.water}" d="M-10 0A10 10 0 0 1 10 0V10H-10Z"/>${night ? `<path fill="${N.warm}" d="M4 -9.2A10 10 0 0 1 10 0V10H3C6 5 7 -3 4 -9.2Z"/>` : ''}</g>`).join('') }, night),
    rig: ($, night) => t => {
      const clock = Capy.clock.now ?? t, p = pose(t, clock), at = Capy.draw($, p, night), [ex, ey] = earAt(at.local, p.turn);
      $('ear').setAttribute('transform', `translate(${ex.toFixed(2)} ${(ey + 12 * p.flat).toFixed(2)}) rotate(${(p.turn * .6 + p.head.rot).toFixed(2)}) scale(1 ${(1 - .42 * p.flat).toFixed(3)})`);
      BUBBLES.forEach((b, i) => { const s = t - b.t, up = track(s, [[0, 0], [SWELL, 1, 'sine']]), pop = track(s, [[SWELL + b.hold, 0], [SWELL + b.hold + POP, 1, 'in2']]), r = b.r / 10, on = s > 0 && pop < 1;
        $('bub' + i).setAttribute('transform', `translate(${b.x} ${((night ? 621 : 607) + p.water.wave(b.x)).toFixed(2)}) scale(${(on ? r * (.6 + .4 * up + .3 * pop) : 0).toFixed(3)} ${(on ? r * up * (1 - pop) : 0).toFixed(3)})`); });
    } };
})();
