// A log comes up right in front of it. It leans its chin on it, pushes it under with its weight, and the log comes up again behind its back, out of the way, and stays there: `rest` can repeat.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io } = Capy, REST = 10, D = 15, H = 24, FLOAT = 595, RIGHT = 704, LEFT = 216, TOUCH = 4.45, LET = 5.75, UP = 6.95, ROOM = -34;
  // a wave born at x0 at t0: it bends the surface there by `amp` (+ down), runs outwards and is dead after `life`
  const wave = (x, t, t0, x0, amp, life = 1.8, len = 260) => { const s = t - t0; if (s <= 0 || s >= life) return 0;
    const d = Math.abs(x - x0), c = len * .7;
    return amp * smooth(0, .22, s) * Math.exp(-3 * s / life) * smooth(life, life * .55, s) * smooth(c * s + len * .3, c * s - len * .3, d) * Math.cos(2 * Math.PI * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
  // The nap's way of lowering the head: back and nape overlap inside the body, so the head sinks into the shoulders with a clean fold, and the throat goes down with it.
  const [, a1, b1, c1] = DRAWING.body.replace('V625', 'V690').match(/(.*V599)(C299 .*416\.4)(C469\.5 .*)Z/);
  const FRONT = K.parse(a1, 3), BACK = K.parse(`M298 599${b1}C490 412 515 412 545 420`, 3), NAPE = K.parse(`M545 470L474 470C470 450 468.2 435 468.7 416.4${c1}L527 298`, 3);
  const line = path => [['L', path[0][1]], ...path.slice(1)];
  const outline = f => [...K.warp(FRONT, q => f(q)), ...line(K.warp(BACK, q => f(q, .15 * smooth(380, 545, q[0])))), ...line(K.warp(NAPE, q => f(q, 1))), ['Z']];
  const place = ({ head: h, breath: k, ear }) => { const low = K.clamp(h.y / 90);
    return (p, w) => { const [x, y] = p; w ??= K.mix(Capy.headness(p), Math.max(Capy.headness(p), 1 - smooth(500, 692, y)), low * smooth(500, 580, x));
      let q = K.rot(p, Capy.EAR, ear.rot * Capy.earness(p)); q = [q[0] + k * (q[0] - 480) / 180 * (1 - w) * smooth(690, 560, q[1]), q[1] - k * .5 * (1 - w) * smooth(560, 430, q[1])];
      q = K.rot(q, Capy.NECK, h.rot * w); return [q[0] + h.x * w, q[1] + h.y * w]; }; };
  // a damped mass pushed towards `to`, with starting speed v: one small overshoot, then rest
  const settle = (t, to, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t); return to * (1 - e * (Math.cos(q * t) + z * w / q * Math.sin(q * t))) + v / q * e * Math.sin(q * t); };
  const pose = t => {
    const p = Capy.idle(t, { bob: 5, ripple: 5, blinks: [8.9, 12.5] }), h = p.head, s = k => track(t, k);
    h.y = s([[1.9, 0], [2.9, 20, 'sine'], [3.2, 20], [3.6, 12, 'sine'], [TOUCH, 84, 'in2'], [TOUCH + .25, 90, 'out2'], [LET, 124, 'sine'], [LET + .35, 127, 'sine'], [8, -3, 'sine'], [8.8, 0, 'sine']]);
    h.rot = s([[1.8, 0], [2.8, 7, 'sine'], [3.2, 7], [3.6, 4, 'sine'], [TOUCH, 8, 'sine'], [LET, 5, 'sine'], [7.9, -1, 'sine'], [8.8, 0, 'sine']]);
    p.y += s([[3.6, 0], [TOUCH, 7, 'sine'], [TOUCH + .4, 4, 'sine'], [LET, 42, 'sine'], [LET + .4, 46, 'sine'], [8.4, -3, 'sine'], [9.2, 0, 'sine']]); p.x = ROOM * s([[1.4, 0], [2.6, 1, 'sine'], [6.4, 1], [8.8, -.65, 'sine']]);
    p.breath = s([[2.9, 0], [3.6, 5, 'sine'], [5.2, 0, 'sine']]);
    p.eye.x = s([[1.35, 0], [1.75, 9, io], [6.9, 9], [7.3, -11, io], [8.5, -11], [9.1, 0, io]]); p.eye.y = s([[1.35, 0], [1.75, 9, io], [6.9, 9], [7.3, 2, io], [9.1, 0, io]]);
    p.eye.lid *= s([[TOUCH - .2, 1], [TOUCH + .3, .35, io], [LET + .2, .35], [6.9, 1, io]]);
    p.ear.rot = s([[1.15, 0], [1.35, -10, io], [2.3, 0, io], [UP, 0], [UP + .16, -16, io], [UP + .9, -10, io], [8.8, 0, io]]);
    p.map = place(p); return p;
  };
  const jaw = t => Capy.mapper(pose(t))([688, 461], 1)[1];
  const press = t => Math.max(0, jaw(t) + H - 4 - FLOAT), END = press(LET);
  const log = t => {
    if (t < UP) { const s = t - 1, sway = .8 * Math.sin(2 * Math.PI * t / 2.4) * smooth(2.4, 3, t) * smooth(TOUCH, TOUCH - .4, t), d = t < LET ? press(t) : END + 40 * smooth(LET, LET + .5, t), go = track(t, [[LET - .15, 0], [UP - .05, 1, 'sine']]);
      return [mix(RIGHT, LEFT, go), 690 + settle(s, FLOAT - 690, 0, 3.9, .5) + d, settle(s, -11, 0, 4, .6) + settle(s - .4, 11, 0, 4, .5) + sway + .1 * d * smooth(0, 1, 1 - go)]; }
    const s = t - UP; return [LEFT + 8 + settle(s, -8, 0, 2.6, .7), 680 + settle(s, FLOAT - 680, -20, 5.2, .68) + 2 * Math.sin(2 * Math.PI * t / 5) * smooth(7.6, 9, t), -12 * (1 - smooth(0, .9, s)) + settle(s - .1, 0, 50, 5, .35)];
  };
  return { duration: D, phases: { arrive: [0, 2.9], push: [2.9, 6.4], clear: [6.4, REST], rest: [REST, D] },
    markup: (u, night) => Capy.markup(u, { back: `<g id="${u}-log"><rect x="-66" y="-${H}" width="124" height="${2 * H}" rx="13" fill="${night ? '#4b303a' : '#7c4b28'}"/><path d="M-44 -6H-8M4 8H26" stroke="${night ? '#33222d' : '#623919'}" stroke-width="6" stroke-linecap="round"/><ellipse cx="54" rx="13" ry="${H}" fill="${night ? Capy.N.warm : '#c79a66'}"/><ellipse cx="54" rx="5.5" ry="9.5" fill="${night ? '#8a4a2c' : '#96683b'}"/></g>` }, night),
    rig: ($, night) => t => {
      const p = pose(t), [x, y, r] = log(t), W = p.water.parts, under = smooth(LET - .2, LET + .3, t) * smooth(UP + .2, UP - .2, t);
      const open = track(t, [[.5, 0], [1.3, 1, 'sine'], [6.8, 1], [8.8, 0, 'sine']]); W['ripple-1'].right = 84 * open; W['dash-3'].x = 70 * open; W['ripple-1'].left = -78 * track(t, [[5.9, 0], [7, 1, 'sine']]);
      p.water.wave = X => wave(X, t, 1.15, RIGHT, -12, 2) + wave(X, t, TOUCH, 660, 6, 1.4) + wave(X, t, LET, 680, 12, 2) + wave(X, t, UP + .05, LEFT, -13, 2.2) - 7 * under * Math.exp(-(((X - x) / 62) ** 2));
      p.outline = outline; Capy.draw($, p, night);
      $('log').setAttribute('transform', `translate(${(x - p.x).toFixed(2)} ${(y - p.y + p.water.wave(x) * .4).toFixed(2)}) rotate(${r.toFixed(2)})`);
    } };
})();
