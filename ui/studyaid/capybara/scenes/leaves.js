// It is asleep under some leaves for as long as it is told. It wakes, gathers itself, shakes them off, and they come down slowly and go under.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { track, smooth, mix, clamp } = K, { io, bez } = Capy, NAP = 5, D = 10, soft = bez(.37, 0, .63, 1), SHAKE = [3.9, 5.5], HZ = 2.6;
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
  // [where it lies on the animal (drawing), tilt there, size, colour, when it lets go, speed when it goes, where it lands, when]
  const TONES = [['#d9812f', '#9c5420', '#f0a448'], ['#5d9a62', '#2b5f58', '#7fa860'], ['#c9563a', '#7d2f2c', '#e8804a']];
  const LEAVES = [[[592, 284], -5, 1.3, 0, 4.38, [-250, -240], 372, 7.1], [[700, 282], 10, 1.15, 1, 4.5, [170, -150], 738, 6.5], [[408, 436], -32, 1.35, 2, 4.5, [-60, -190], 236, 6.6], [[372, 505], -24, 1.15, 1, 4.85, [-90, -130], 300, 7]];
  const SHAPE = 'M-34 -1C-24 -17 8 -20 38 -3C18 16 -14 19 -33 5L-47 10Q-51 5 -46 4Z', LIT = 'M-34 -1C-24 -17 8 -20 38 -3C10 -8 -14 -8 -34 -1Z';
  const lid = t => track(t, [[2.1, .4], [2.5, .8, io], [3.3, .8], [3.8, .35, io], [5.5, .35], [6, 1, io]]);
  const pose = T => { // T goes on through the nap; t is that of the waking
    const t = Math.max(0, T - NAP), p = Capy.idle(T, { bob: NAP, ripple: NAP, blinks: [NAP + 8.6] }), h = p.head, s = t - SHAKE[0], on = smooth(0, .5, s) * smooth(SHAKE[1] - SHAKE[0], .7, s), sh = (late, a) => a * on * Math.sin(2 * Math.PI * HZ * (s - late));
    h.y = track(t, [[2.3, 127], [3, 108, soft], [3.25, 108], [3.85, 118, soft], [4.6, 62, soft], [5.3, 52], [7.1, -4, soft], [8, 0, soft]]);
    h.rot = track(t, [[2.3, 7], [3, 4, soft], [3.25, 4], [3.85, 8, soft], [4.6, 1, soft], [7, -1, soft], [8, 0, soft]]) + sh(0, 8); h.x = sh(.02, 11);
    p.x = sh(.09, -5); p.ear.rot = track(t, [[0, -7], [2.2, -7], [2.45, 3, io], [3.2, 0, io]]) + sh(.08, 26);
    p.y += track(t, [[2.4, 32], [3.85, 37, soft], [5.4, 24, soft], [7.6, 0, soft]]); p.breath = T < NAP ? 9 * Capy.swing(T, NAP) : track(t, [[0, 0], [1.2, 9, soft], [2.4, 2, soft], [3.5, 9, soft], [5.2, 0, soft]]);
    p.sag = track(t, [[2.1, 12], [2.5, 3, io], [3.3, 3], [3.8, 9, io], [5.5, 9], [6, 0, io]]); p.lid = lid(t) ; p.eye.lid = Math.min(p.eye.lid, p.lid);
    p.map = place(p); return p;
  };
  const sit = (i, T) => { const at = Capy.mapper(pose(T)), [x, y] = at(LEAVES[i][0]), a = at([LEAVES[i][0][0] + 1, LEAVES[i][0][1]]); return [x, y, LEAVES[i][1] + Math.atan2(a[1] - y, a[0] - x) * 180 / Math.PI]; };
  const FROM = LEAVES.map((l, i) => sit(i, NAP + l[4]));
  // thrown, it soon loses its speed; then it comes down from side to side, and lies flat on the water
  const fly = (i, t) => { const [, , , , go, [vx, vy], X, hit] = LEAVES[i], [x0, y0, r0] = FROM[i], s = t - go, T = hit - go, k = s / T, c = .28, px = vx * c * (1 - Math.exp(-s / c)), py = vy * c * (1 - Math.exp(-s / c)), ex = vx * c * (1 - Math.exp(-T / c)), ey = vy * c * (1 - Math.exp(-T / c)), dir = i % 2 ? 1 : -1;
    const sway = Math.sin(2 * Math.PI * 1.5 * k) * Math.sin(Math.PI * k), fall = .35 * k * k + .65 * smooth(0, 1, k) * k + 0;
    return [x0 + px + (X - x0 - ex) * smooth(0, 1, k) + dir * 30 * sway, y0 + py + (604 - y0 - ey) * fall - 8 * Math.abs(sway), mix(r0, 0, smooth(0, 1, k)) + dir * 34 * Math.cos(2 * Math.PI * 1.5 * k) * Math.sin(Math.PI * k)]; };
  return { duration: NAP + D, phases: { asleep: [0, NAP], shake: [NAP, NAP + 5.5], fall: [NAP + 5.5, NAP + D] },
    markup: (u, night) => Capy.markup(u, { front: `<g ${night ? '' : `clip-path="url(#${u}-cut)"`}>${LEAVES.map((l, i) => `<g id="${u}-leaf${i}"><path fill="${TONES[l[3]][night ? 1 : 0]}" d="${SHAPE}"/>${night ? `<path fill="${TONES[l[3]][2]}" d="${LIT}"/>` : ''}</g>`).join('')}</g>` }, night),
    rig: ($, night) => T => {
      const t = Math.max(0, T - NAP), p = pose(T), hold = track(t, [[3.4, 0], [5.6, 1, soft], [8, 1], [9.5, 0, soft]]), reach = track(t, [[3.4, 1], [5, .6, soft], [7.6, 0, soft]]); p.water.parts['ripple-1'].right = 72 * Math.max(.78 * reach, hold); p.water.parts['dash-3'].x = 62 * Math.max(reach, hold); 
      const left = track(t, [[5.4, 0], [6.1, 1, soft], [8.8, 1], [10.6, 0, soft]]); p.water.parts['ripple-1'].left = -46 * left;
      p.water.wave = x => wave(x, t, 4, 640, 7, 1.8) + wave(x, t, 4.5, 330, -5, 1.8) + LEAVES.reduce((a, l) => a + wave(x, t, l[7], l[6], 2.5, 1.3, 150), 0);
      p.outline = outline; p.eyePath = f => K.warp(Capy.EYE, ([x, y]) => f([x, 331.85 + (y - 331.85) * p.eye.lid + p.sag * (.5 - ((x - 606.3) / 39) ** 2)], 1));
      Capy.draw($, p, night);
      LEAVES.forEach((l, i) => { const [x, y, r] = t < l[4] ? sit(i, T) : t < l[7] ? fly(i, t) : [l[6] + 6 * (1 - Math.exp(-(t - l[7]) / .8)) * (i % 2 ? 1 : -1), 604 + p.water.wave(l[6]) + 34 * smooth(l[7] + .9, l[7] + 3, t), 0]; const flat = t < l[4] ? 1 : 1 - .35 * smooth(l[7] - .5, l[7], t);
        $('leaf' + i).setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${r.toFixed(2)}) scale(${l[2]} ${(l[2] * flat).toFixed(3)})`); });
    } };
})();
