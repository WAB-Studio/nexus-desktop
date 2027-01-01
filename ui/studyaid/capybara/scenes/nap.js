// It gets drowsy, nods off with the chin on the water, sleeps, wakes with a small start. 24 s; `asleep` is a loop by itself: what repeats has a period that divides its 8 s.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { io, bez } = Capy, T = K.track, heavy = bez(.5, 0, .4, 1), soft = bez(.37, 0, .63, 1), quick = bez(.3, 0, .3, 1);
  // The drawing's outline in three parts. Back and nape overlap inside the body, so the head can sink into the shoulders with a clean fold instead of a lump.
  const [, a, b, c] = DRAWING.body.replace('V625', 'V690').match(/(.*V599)(C299 .*416\.4)(C469\.5 .*)Z/);
  const FRONT = K.parse(a, 3), BACK = K.parse(`M298 599${b}C490 412 515 412 545 420`, 3), NAPE = K.parse(`M545 470L474 470C470 450 468.2 435 468.7 416.4${c}L527 298`, 3), EYE = K.parse(DRAWING.eye, 2);
  const line = path => [['L', path[0][1]], ...path.slice(1)];
  const outline = f => [...K.warp(FRONT, q => f(q)), ...line(K.warp(BACK, q => f(q, .15 * K.smooth(380, 545, q[0])))), ...line(K.warp(NAPE, q => f(q, 1))), ['Z']];
  // The head's weight; as the head goes down the throat goes with it, and so does the light on it.
  const place = ({ head: h, breath: k, ear }) => { const low = K.clamp(h.y / 90);
    return (p, w) => { const [x, y] = p; w ??= K.mix(Capy.headness(p), Math.max(Capy.headness(p), 1 - K.smooth(500, 692, y)), low * K.smooth(500, 580, x));
      let q = K.rot(p, Capy.EAR, ear.rot * Capy.earness(p)); q = [q[0] + k * (q[0] - 480) / 180 * (1 - w) * K.smooth(690, 560, q[1]), q[1] - k * .5 * (1 - w) * K.smooth(560, 430, q[1])];
      q = K.rot(q, Capy.NECK, h.rot * w); return [q[0], q[1] + h.y * w]; }; };
  // a slow wave that leaves the chin at t0 and dies as it travels
  const ring = (t, t0, amp) => x => { const r = Math.hypot(x - 690, 50) - 50, s = t - t0 - r / 190; return s <= 0 ? 0 : amp * Math.exp(-r / 260) * K.smooth(0, .35, s) * Math.exp(-1.7 * s) * Math.sin(2 * Math.PI * .75 * s); };
  return { duration: 24, phases: { doze: [0, 10], asleep: [10, 18], wake: [18, 24] },
    markup: (u, night) => Capy.markup(u, {}, night),
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [] }), h = p.head;
      const lid = T(t, [[.9, 1], [1.3, .4, io], [1.5, .4], [2.1, 1, io], [3.1, 1], [3.7, .4, io], [4.3, .4], [5, .7, io], [5.5, .7], [6.2, .45, io], [18.25, .45], [18.43, .7, io], [19.5, .7], [20.3, 1, io]]);
      const sag = T(t, [[.95, 0], [1.3, 6, io], [1.5, 6], [1.95, 0, io], [3.2, 0], [3.7, 9, io], [4.3, 9], [4.85, 0, io], [5.6, 0], [6.3, 12, io], [18.25, 12], [18.43, 0, io]]);
      h.rot = T(t, [[1.05, 0], [1.7, 2.5, heavy], [2.6, .5, soft], [3.3, .5], [4.2, 4.5, heavy], [5.2, 2.5, soft], [5.9, 2.5], [6.9, 5, heavy], [7.3, 5], [8.8, 7, heavy], [18.28, 7], [18.62, 3, quick], [19.7, 3], [21.5, 0, soft]]);
      h.y = T(t, [[1.05, 0], [1.7, 8, heavy], [2.6, 2, soft], [3.3, 2], [4.2, 19, heavy], [5.2, 11, soft], [5.9, 11], [6.9, 48, heavy], [7.3, 48], [8.9, 127, heavy], [18.28, 127], [18.62, 100, quick], [19.7, 100], [21.7, 0, soft]]);
      p.y += T(t, [[6.1, 0], [7.2, 8, soft], [7.5, 8], [9.3, 32, soft], [19.9, 32], [22, 0, soft]]);
      p.breath = T(t, [[4.6, 0], [5.9, 6, soft], [8.6, 0, soft], [10, 0], [13.2, 18, soft], [13.6, 18], [17.6, 0, soft]]);
      p.ear.rot = T(t, [[7.3, 0], [9.2, -7, soft], [18.28, -7], [18.55, 3, quick], [19.8, 3], [21, 0, soft]]);
      // the front bar reaches under the chin; the loose dash makes room
      const reach = T(t, [[7, 0], [8.6, 1, soft], [19.6, 1], [22, 0, soft]]); p.water.parts['ripple-1'].right = 56 * reach; p.water.parts['dash-3'].x = 48 * reach;
      const land = ring(t, 8.3, 5 * K.smooth(10, 9, t)), start = ring(t, 18.35, 7 * K.smooth(24, 22, t)); p.water.wave = x => land(x) + start(x);
      p.map = place(p); p.outline = outline;
      p.eyePath = f => K.warp(EYE, ([x, y]) => f([x, 331.85 + (y - 331.85) * lid + sag * (.5 - ((x - 606.3) / 39) ** 2)], 1)); // shut, the dash is a soft arc
      Capy.draw($, p, night);
    } };
})();
