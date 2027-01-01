// It brings a box out from behind it, pushes it over the water with its chest, taps the lid with its chin, and the box opens. It ends beside the open box: a still pose of its own.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io, C, N } = Capy, D = 10, W2 = 50, TOP = 542, PUSH = [3, 4.5], STOP = 682, TAP = 5.7, POP = 6.5, END = -124;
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
  const settle = (t, to, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t); return to * (1 - e * (Math.cos(q * t) + z * w / q * Math.sin(q * t))) + v / q * e * Math.sin(q * t); };
  const place0 = t => track(t, [[.8, 0], [2.6, -148, 'sine'], [PUSH[0], -151, 'sine'], [PUSH[1], -72, 'sine'], [5.6, END, 'sine']]);
  // while it is pushed the chest is against it; then it goes on by itself and stops
  const V = (place0(4) - place0(3.98)) / .02, X4 = 650 + place0(4) + W2, box = t => t < .8 ? 500 : t < PUSH[0] ? mix(500, 650 + place0(PUSH[0]) + W2, smooth(.8, 2.8, t)) : t < 4 ? 650 + place0(t) + W2 : STOP - (STOP - X4) * Math.exp(-V / (STOP - X4) * (t - 4));
  const FLIES = [[-20, 6.55, 660, 372, 1], [6, 6.85, 742, 330, .9], [22, 7.2, 776, 420, .75]]; // from where in the box, when, where to, size
  const pose = t => {
    const p = Capy.idle(t, { bob: 5, ripple: 5, blinks: [9] }), h = p.head, s = k => track(t, k);
    p.x = place0(t); h.y = s([[2.4, 0], [3.2, 6, 'sine'], [4.6, 0, 'sine'], [4.9, -4, 'sine'], [TAP, 84, 'sine'], [TAP + .15, 84], [POP, 10, 'sine'], [7.3, -6, 'sine'], [8.4, 4, 'sine']]); h.x = s([[TAP + .15, 0], [POP, 34, 'sine'], [POP + .2, 34], [7.6, 0, 'sine']]);
    h.rot = s([[1.5, 0], [2.6, 5, 'sine'], [PUSH[0], 7, 'sine'], [PUSH[1], 1, 'sine'], [4.9, -2, 'sine'], [TAP, 7, 'sine'], [TAP + .15, 7], [POP, -3, 'sine'], [7.1, -7, 'sine'], [7.5, -7], [8.6, 8, 'sine']]);
    p.y += s([[PUSH[0] - .4, 0], [PUSH[0] + .6, 7, 'sine'], [5, 0, 'sine']]);
    p.eye.x = s([[.9, 0], [1.3, 9, io], [6.6, 9], [6.9, 11, io], [7.9, 11], [8.4, 9, io]]); p.eye.y = s([[.9, 0], [1.3, 10, io], [6.55, 10], [6.9, -9, io], [7.9, -9], [8.4, 10, io]]);
    p.ear.rot = s([[POP, 0], [POP + .15, -14, io], [7.2, -6, io], [8.4, 0, io]]);
    p.map = place(p); return p;
  };
  // the snout lifts the lid by its edge; past the top it falls back by itself
  const held = t => { const [x, y] = Capy.mapper(pose(t))([754, 440], 1); return Math.max(0, Math.atan2(TOP + 3 - y, STOP + W2 - x) * 180 / Math.PI); };
  const A0 = held(POP), SPEED = (A0 - held(POP - .02)) / .02, lid = t => t < TAP + .1 ? 0 : t < POP ? held(t) * smooth(TAP + .1, TAP + .5, t) : A0 + settle(t - POP, 113 - A0, Math.max(60, SPEED), 5.5, .62);
  return { duration: D, phases: { brings: [0, PUSH[0]], pushes: [PUSH[0], 5.3], opens: [5.3, 8.6], rests: [8.6, D] },
    markup: (u, night) => { const c = night ? { box: '#6d2b33', lit: '#c96a3c', band: '#a8742f', lid: '#85353a', glow: N.lamp } : { box: '#c9563a', band: '#f2bf4a', lid: '#ab4430', glow: '#f2bf4a' };
      return Capy.markup(u, { back: `<g id="${u}-box"><path id="${u}-glow" fill="${c.glow}" opacity="0"/><rect x="${-W2}" y="0" width="${2 * W2}" height="96" rx="6" fill="${c.box}"/>${night ? `<path fill="${c.lit}" d="M34 0H52Q58 0 58 6V90Q58 96 52 96H22Q36 50 34 0Z"/>` : ''}<rect x="-10" y="0" width="20" height="96" fill="${c.band}"/><g id="${u}-lid"><rect x="${-2 * W2 - 6}" y="-18" width="${2 * W2 + 12}" height="22" rx="6" fill="${c.lid}"/><rect x="${-W2 - 10}" y="-18" width="20" height="22" fill="${c.band}"/></g></g>${FLIES.map((_, i) => `<circle id="${u}-spark${i}" r="0" fill="${c.glow}"/>`).join('')}` }, night); },
    rig: ($, night) => t => {
      const p = pose(t), X = box(t), W = p.water.parts, a = lid(t), press = settle(t - TAP, 0, 18, 7, .5) + settle(t - POP - .25, 0, 40, 7, .5), sink = TOP + press + 1.4 * Math.sin(2 * Math.PI * (t / 5)) * smooth(7, 8, t);
      W['ripple-1'].left = .54 * p.x; const wide = track(t, [[2, 0], [3.8, 1, 'sine']]); W['ripple-1'].right = 62 * wide; W['dash-3'].x = 48 * wide;
      p.water.wave = x => wave(x, t, 1.2, 560, 5, 1.8) + wave(x, t, 3.4, 690, -7, 2.2) + wave(x, t, POP + .25, STOP, 7, 1.8);
      p.outline = outline; Capy.draw($, p, night);
      const lean = track(t, [[PUSH[0], 0], [PUSH[0] + .5, -2.5, 'sine'], [4.3, 1.5, 'sine'], [5.2, 0, 'sine']]);
      $('box').setAttribute('transform', `translate(${(X - p.x).toFixed(2)} ${(sink - p.y + p.water.wave(X) * .4).toFixed(2)}) rotate(${lean.toFixed(2)} 0 84)`);
      $('lid').setAttribute('transform', `translate(${W2} 0) rotate(${a.toFixed(2)})`);
      const g = track(t, [[POP + .05, 0], [POP + .8, 1, 'sine']]), r = 15 * g; $('glow').setAttribute('opacity', g > 0 ? 1 : 0); $('glow').setAttribute('d', `M${-W2 + 7} 3C${-W2 + 9} ${(-r).toFixed(2)} ${W2 - 9} ${(-r).toFixed(2)} ${W2 - 7} 3Z`);
      FLIES.forEach(([dx, go, x1, y1, size], i) => { const k = Math.max(0, Math.min(1, (t - go) / 2.1)), e = Capy.io(k), x0 = STOP + dx, x = mix(x0, x1, e * e) + 16 * Math.sin(Math.PI * 2 * k) * (i % 2 ? 1 : -1), y = mix(TOP + 14, y1, e); const c = $('spark' + i); c.setAttribute('cx', (x - p.x).toFixed(2)); c.setAttribute('cy', (y - p.y).toFixed(2)); c.setAttribute('r', (10 * size * smooth(0, .15, k) * smooth(1, .72, k)).toFixed(2)); });
    } };
})();
