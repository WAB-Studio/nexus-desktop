// Its headphones drop on its head, as the orange does: it looks up, they land, open, close on the ear, the head and the water yield, and it listens with its eyes shut a moment. `worn` is the still pose with them on (t = 4), which also loops.
import { Capy, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix } = K, { bez } = Capy, soft = bez(.37, 0, .63, 1), quick = bez(.3, 0, .4, 1), D = 8;
  const ON = 1.65, FALL = .68, G = 1150, HIGH = G * FALL * FALL / 2; // when they land, how long they fall
  const settle = (t, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z); return v / q * Math.exp(-z * w * t) * Math.sin(q * t); };
  const HEAD = (() => { const p = Capy.idle(ON, { bob: 4, ripple: 4, blinks: [] }); p.head.rot = -3; return Capy.mapper(p)([590, 300], 1)[1]; })(); // where the head is when they meet it
  const DAY = { band: '#46609a', cup: '#46609a', pad: '#33477a', shine: '#6d86bd' }, NIGHT = { band: '#4a6bb0', cup: '#4a6bb0', pad: '#35548f', shine: '#e8994a' };
  // Drawn as worn, in the drawing's own coordinates. The band goes over the head and behind it, so it is drawn twice: whole behind, its near half in front.
  const WHOLE = 'M524 340C521 296 548 268 598 267C642 266 666 280 668 318', NEAR = 'M524 340C522.1 309 535.1 286 560.6 275';
  const set = (c, night) => `<ellipse cx="524" cy="349" rx="27" ry="34" fill="${c.pad}"/><ellipse cx="520" cy="349" rx="20" ry="27" fill="${c.cup}"/><path d="${night ? 'M541 323C549 336 549 362 541 375C555 364 556 334 541 323Z' : 'M511 338C513 332 517 329 522 329'}" ${night ? `fill="${c.shine}"` : `stroke="${c.shine}" stroke-width="5" fill="none" stroke-linecap="round"`}/>`;
  const band = (d, c) => `<path d="${d}" stroke="${c.band}" stroke-width="16" fill="none" stroke-linecap="round"/>`;
  return { duration: D, still: 4, phases: { on: [0, 4], worn: [4, D] },
    markup: (u, night) => { const c = night ? NIGHT : DAY;
      return Capy.markup(u, { back: `<g id="${u}-behind">${band(WHOLE, c)}<ellipse cx="668" cy="345" rx="18" ry="32" fill="${c.pad}"/>${set(c, night)}</g>`, worn: `<g id="${u}-front">${band(NEAR, c)}${set(c, night)}</g>` }, night); },
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [6.1] }), h = p.head, land = t - ON;
      // They fall from above the picture, one side a little low, open as they meet the head, close on it and rest.
      const d = Math.min(0, land), y = d < -FALL ? -320 : -HIGH + G * (d + FALL) ** 2 / 2, tilt = -9 * T(t, [[ON - .1, 1], [ON + .16, 0, 'out2']]) + settle(land - .08, 46, 13, .4);
      const open = 1 + .05 * smooth(-.16, 0, land) * smooth(.5, .05, land) + settle(land, .9, 14, .4), meet = smooth(-.1, 0, land);
      h.rot = T(t, [[.5, 0], [1.1, -3, soft], [ON, -3], [ON + .5, 0, soft], [2.75, 0], [3.2, -4, soft], [3.6, -4], [3.98, 0, soft]]) + settle(land, 42, 8, .5);
      h.y = settle(land, 190, 8.5, .55); p.y += settle(land - .07, 70, 5.5, .5) * smooth(3.95, 3.2, t);
      p.ear.rot = T(t, [[ON - .02, 0], [ON + .1, -10, quick], [ON + .45, -8], [ON + .7, 3, quick], [ON + 1, 0, soft], [2.8, 0], [2.95, -8, quick], [3.15, 2, soft], [3.5, 0, soft], [5.2, 0], [5.36, -7, quick], [5.55, 1, soft], [5.9, 0, soft]]);
      p.eye.y = T(t, [[.45, 0], [.95, -10, soft], [ON, -10], [ON + .6, 0, soft]]);
      p.eye.lid *= T(t, [[ON - .01, 1], [ON + .1, .25, quick], [ON + .32, .25], [ON + .75, 1, soft]]) * T(t, [[2.8, 1], [3.15, .3, soft], [3.5, .3], [3.9, 1, soft]]);
      p.water.wave = x => { const s = land - .1 - Math.abs(x - 474) / 400; return s <= 0 || s > 1.7 ? 0 : 9 * Math.sin(2 * Math.PI * s / .95) * Math.exp(-2.1 * s) * smooth(0, .28, s) * smooth(1.6, 1, s) * smooth(3.95, 3.4, t); };
      const at = Capy.draw($, p, night), o = at.local([590, 300], 1);
      const place = `translate(${mix(590, o[0], meet).toFixed(2)} ${(land < 0 ? HEAD + y - p.y : o[1] + settle(land, 60, 15, .5)).toFixed(2)}) rotate(${(land < 0 ? -3 : h.rot).toFixed(2)}) translate(-590 -300) rotate(${tilt.toFixed(2)} 596 268) translate(596 0) scale(${open.toFixed(4)} 1) translate(-596 0)`;
      for (const n of ['behind', 'front']) $(n).setAttribute('transform', place);
    } };
})();
