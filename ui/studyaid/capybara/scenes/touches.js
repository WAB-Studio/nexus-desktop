// Four short answers to a click, each on top of what the animal is doing: an ear flick, a splash, a bubble, a quick dip. Each
// begins and ends adding nothing. Shared by the scenes that take them: `answer` for the pose, `slots` for the markup and, once
// drawn, `place`.
import { Capy, K } from "../rig";

const { track, smooth, mix } = K, { C, N, io } = Capy, TAU = 2 * Math.PI, G = 1500, SEA = 612;
const EAR = 0, SPLASH = 2.5, BUBBLE = 5.6, DIP = 8.8;
export const touches = { ear: [EAR, 1.3], splash: [SPLASH, SPLASH + 2.3], bubble: [BUBBLE, BUBBLE + 2.5], dip: [DIP, DIP + 2.5] };
// a wave born at x0: bends the surface there, runs outwards and dies
const wave = (x, s, x0, amp, life, len = 260) => { if (s <= 0 || s >= life) return 0; const d = Math.abs(x - x0), c = len * 1.1;
  return amp * smooth(0, .12, s) * Math.exp(-2.6 * s / life) * smooth(life, life * .5, s) * smooth(c * s + len * .35, c * s - len * .25, d) * Math.cos(TAU * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
// drops: when and where each leaves, with what speed, and its size
const HIT = SPLASH + .62, SPRAY = [[292, -105, -590, 16], [278, -200, -420, 11], [690, 150, -450, 17], [704, 205, -330, 12]].map(([x, vx, vy, r], i) => ({ t: HIT + .02 + .03 * (i % 3), x, y: SEA, vx, vy, r }));
const RUN = [{ t: DIP + 1.5, x: 712, r: 10 }, { t: DIP + 1.74, x: 690, r: 8 }], HANG = .22; // off the jaw after the dip
const DROP = 'M0-16C2-10 10-6 10 1A10 10 0 0 1-10 1C-10-6-2-10 0-16Z';
const B = { t: BUBBLE + .25, x: 754, r: 21, pop: BUBBLE + 1.72 };

const climb = s => { const k = Math.max(0, s - .3); return [B.x + 32 * smooth(0, 1.15, k), SEA + 6 - 192 * k * k / (k + .22)]; }; // it starts slowly and drifts out, to burst against the nose
// The ear as a round shape of its own, so that it turns on its root without bending the head: the body's own ear goes in under it. Same place and size when it is still.
const ROOT = [521, 326]; export const tuck = (q, c) => { const dx = q[0] - 495.5, dy = q[1] - 335.5, a = dx * .643 - dy * .766, d = -dx * .766 - dy * .643; return c && a > -14 && a < 64 && d > 0 && d < 60 ? [q[0] + .766 * d * c, q[1] + .643 * d * c] : q; }, earAt = (f, turn) => f(K.rot([503, 309], ROOT, turn), 1);
/** Adds to a pose what the animal does `t` seconds into `touches`. */
export const answer = (p, t) => {
  const W = p.water.parts, calm = p.water.wave; let s;
  // ear: shuts the eye, two flicks, and a look back at who touched it
  s = t - EAR; if (s > 0 && s < 1.3) {
    p.flick = track(s, [[.04, 0], [.13, 5, io], [.22, -52, io], [.34, 12, io], [.46, -36, io], [.6, 6, io], [.78, 0, io]]);
    p.eye.lid *= track(s, [[.02, 1], [.14, .15, io], [.4, .15], [.62, 1, io]]);
    p.head.rot += track(s, [[.06, 0], [.3, 1.8, io], [.5, 1.8], [1.15, 0, io]]); p.head.y += 4 * track(s, [[.06, 0], [.3, 1, io], [.5, 1], [1.15, 0, io]]);
  }
  // splash: rises a little and lets itself drop
  s = t - SPLASH; if (s > 0 && s < 2.3) {
    p.y += track(s, [[0, 0], [.4, -20, io], [.68, 40, 'in2'], [.84, 46, 'out2'], [1.45, -7, io], [1.95, 1.5, io], [2.28, 0, io]]);
    p.head.rot += track(s, [[.08, 0], [.45, -3, io], [.8, 4.5, io], [1.3, -1.2, io], [1.9, 0, io]]); p.head.y += track(s, [[.1, 0], [.46, -3, io], [.8, 11, io], [1.45, -2, io], [2, 0, io]]);
    p.eye.lid *= track(s, [[.45, 1], [.58, .12, io], [.95, .12], [1.25, 1, io]]);
  }
  // bubble: looks down at it, follows it up, and blinks when it bursts
  s = t - BUBBLE; if (s > 0 && s < 2.5) {
    p.eye.x += track(s, [[0, 0], [.25, 12, io], [1.55, 14], [1.95, 14], [2.4, 0, io]]); p.eye.y += track(s, [[0, 0], [.25, 9, io], [.6, 9], [1.45, -13, io], [1.95, -13], [2.4, 0, io]]);
    p.head.rot += track(s, [[.1, 0], [.5, 2.5, io], [.7, 2.5], [1.6, -5, io], [1.85, -5], [2.48, 0, io]]);
    p.eye.lid *= track(s, [[1.5, 1], [1.58, .12, io], [1.66, .12], [1.86, 1, io]]);
  }
  // dip: a short breath, under to the brow, and up again
  s = t - DIP; if (s > 0 && s < 2.5) {
    p.y += track(s, [[0, 0], [.3, -9, io], [1.0, 222, io], [1.2, 222], [1.95, -9, io], [2.25, 2, io], [2.48, 0, io]]);
    p.head.rot += track(s, [[.2, 0], [.6, -4, io], [1.05, 0, io], [1.3, 0], [1.65, -4, io], [2.05, 1.2, io], [2.42, 0, io]]);
    p.eye.lid *= track(s, [[.5, 1], [.72, .12, io], [1.5, .12], [1.75, 1, io]]);
    const open = track(s, [[.3, 0], [.78, 1, io], [1.5, 1], [2.45, 0, io]]);
    W['ripple-1'].right = 94 * open; W['dash-3'].x = 74 * open; W['dash-3'].left = 20 * open; W['ripple-2'].left = -14 * open; W['ripple-2'].right = 46 * open; W['dash-1'].x = -12 * open; W['dash-2'].x = 32 * open;
  }
  const waves = [[HIT, 474, 15, 1.55, 300], [B.t, B.x, 4, .9, 150], [DIP + .55, 715, 9, 1.2], [DIP + 1.45, 560, -9, 1.02]];
  p.water.wave = x => calm(x) + waves.reduce((a, [t0, x0, amp, life, len]) => a + wave(x, t - t0, x0, amp, life, len), 0);
  // the ear turns on its own root, whole
  if (p.flick) { const f = Capy.local(p), c = smooth(0, 6, Math.abs(p.flick)); p.map = (q, w) => f(w === undefined ? tuck(q, c) : q, w); }
  return p;
};
const put = (e, x, y, sx, sy = sx, extra = '') => e.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})${extra} scale(${sx.toFixed(3)} ${sy.toFixed(3)})`);
/** What it needs drawn, by where it goes. */
export const slots = (u, night) => { const col = night ? '#6f93cc' : C.water, drops = (list, id) => list.map((_, i) => `<path id="${u}-${id}${i}" fill="${col}" d="${DROP}"/>`).join('');
  const ring = `<g id="${u}-bubble"><circle r="21" fill="${col}"/><path d="M5-13A14 14 0 0 1 13-5" fill="none" stroke="${night ? '#cfe0f7' : C.eye}" stroke-width="5" stroke-linecap="round"/></g><g id="${u}-burst" stroke="${col}" stroke-width="7" stroke-linecap="round">${[-62, -22, 18, 58].map(a => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return `<path d="M${(20 * c).toFixed(1)} ${(20 * s).toFixed(1)}L${(31 * c).toFixed(1)} ${(31 * s).toFixed(1)}"/>`; }).join('')}</g>`;
  return { back: drops(RUN, 'run'), worn: `<circle id="${u}-ear" r="27.5" fill="${night ? N.dark : C.body}"/>`, front: drops(SPRAY, 'spray') + ring }; };
/** `poseAt(t)`: the scene's pose at another moment of `touches`. */
export const place = ($, p, at, t, poseAt) => {
  const [ex, ey] = earAt(at.local, p.flick || 0); $('ear').setAttribute('cx', ex.toFixed(2)); $('ear').setAttribute('cy', ey.toFixed(2)); $('ear').setAttribute('opacity', p.flick ? 1 : 0);
  SPRAY.forEach((d, i) => { const s = t - d.t, x = d.x + d.vx * s, y = d.y + d.vy * s + G * s * s / 2, on = s > 0 && y < SEA + 12, a = Math.atan2(d.vx, -(d.vy + G * s)) * 180 / Math.PI;
    put($('spray' + i), on ? x : d.x, on ? y : SEA, on ? d.r / 10 * (d.vy + G * s > 0 ? smooth(SEA + 10, SEA - 26, y) : 1) : 0, undefined, ` rotate(${on ? (a + 180).toFixed(1) : 0})`); });
  RUN.forEach((d, i) => { const jaw = T => Capy.mapper(poseAt(T))([d.x, 461]), s = t - d.t, f = s - HANG, k = smooth(0, HANG, s), r = d.r / 10; let [x, y] = jaw(f < 0 ? t : d.t + HANG); if (f > 0) y += G * f * f / 2;
    put($('run' + i), x - p.x, y - p.y - (f < 0 ? d.r * (1 - 2 * k) + 3 : 3 - d.r), s > 0 && y < SEA ? r * mix(.6, 1, k) : 0); });
  const s = t - B.t, up = smooth(0, .5, s), [x, y] = climb(s), live = s > 0 && t < B.pop, b = Math.max(0, t - B.pop);
  put($('bubble'), x, y, live ? .35 + .65 * up : 0); $('bubble').setAttribute('opacity', live ? smooth(0, .12, s).toFixed(3) : 0);
  put($('burst'), ...climb(B.pop - B.t), .8 + .5 * smooth(0, .22, b)); $('burst').setAttribute('opacity', b > 0 ? smooth(.26, .1, b).toFixed(3) : 0);
};
