// It fetches the chain from under the water, pulls the plug, and the level takes it down to the bottom, where it sits and waits. No ending: the scene is taken away when the server is back.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const T = K.track, { bez, N, LINE } = Capy, soft = bez(.37, 0, .63, 1), heavy = bez(.5, 0, .4, 1), quick = bez(.15, 0, .3, 1);
  // The head far down, as in the nap: back and nape overlap inside the body, so it sinks into the shoulders with a clean fold.
  const [, a, b, c] = DRAWING.body.replace('V625', 'V690').match(/(.*V599)(C299 .*416\.4)(C469\.5 .*)Z/);
  const FRONT = K.parse(a, 3), BACK = K.parse(`M298 599${b}C490 412 515 412 545 420`, 3), NAPE = K.parse(`M545 470L474 470C470 450 468.2 435 468.7 416.4${c}L527 298`, 3);
  const line = path => [['L', path[0][1]], ...path.slice(1)];
  const outline = f => [...K.warp(FRONT, q => f(q)), ...line(K.warp(BACK, q => f(q, .15 * K.smooth(380, 545, q[0])))), ...line(K.warp(NAPE, q => f(q, 1))), ['Z']];
  const place = ({ head: h, breath: k, ear }) => { const low = K.clamp(h.y / 90);
    return (p, v) => { const [x, y] = p, w = v ?? K.mix(Capy.headness(p), Math.max(Capy.headness(p), 1 - K.smooth(500, 692, y)), low * K.smooth(500, 580, x));
      let q = K.rot(p, Capy.EAR, ear.rot * Capy.earness(p)); q = [q[0] + k * (q[0] - 480) / 180 * (1 - w) * K.smooth(690, 560, q[1]), q[1] - k * .5 * (1 - w) * K.smooth(560, 430, q[1])];
      q = K.rot(q, Capy.NECK, h.rot * w); q = [q[0] + h.x * w, q[1] + h.y * w];
      if (v === undefined) q[0] += (x - q[0]) * K.smooth(600, 645, x) * K.smooth(725, 664, x) * K.smooth(430, 462, y); // the throat stays over the chest
      return q; }; };
  // Under the water it has feet, seen only when the water is gone.
  const WHOLE = K.parse(a.replace('V690H298V599', 'V636C672 636 686 648 686 668H566C566 650 556 644 540 644H516C500 644 490 650 490 668H330C306 668 298 640 298 599'), 3);
  const sitting = f => [...K.warp(WHOLE, q => f(q)), ...outline(f).slice(FRONT.length)];
  const POP = 4.5, BOTTOM = 116, SEAT = 67, MOUTH = [726, 436], CHAIN = 142, DRIP = 14.6, END = 19;
  const fall = t => T(t, [[POP + .15, 0], [9.6, BOTTOM, bez(.45, 0, .45, 1)]]);
  const swing = t => t < POP ? 0 : 5 * Math.exp(-.9 * (t - POP)) * Math.sin(2 * Math.PI * .75 * (t - POP)) * K.smooth(11, 8, t);
  const pose = t => {
    const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [10.2, 12.6] }), h = p.head, D = fall(t), still = K.smooth(3.2, .8, t);
    // floats down with the level until its feet touch
    const d = SEAT - D, sit = SEAT - (d + Math.sqrt(d * d + 90)) / 2 + (SEAT + Math.sqrt(SEAT * SEAT + 90)) / 2 - SEAT;
    p.y = p.y * still + sit + T(t, [[3.4, 0], [4.3, 9, soft], [POP + .02, 9], [POP + .5, -5, quick], [POP + 1.6, 0, soft]]);
    h.y = T(t, [[.7, 0], [2.3, 141, heavy], [2.75, 141], [3.6, 100, soft], [POP, 95, soft], [POP + .42, -16, quick], [POP + 1.5, 0, soft], [9.3, 0], [10.6, 8, soft], [12.9, 8], [14, 20, soft], [16.4, 20], [17.8, 8, soft]]);
    h.rot = T(t, [[.8, 0], [2.3, 17, heavy], [2.75, 17], [3.6, 11, soft], [POP, 9, soft], [POP + .42, -9, quick], [POP + 1.7, -2, soft], [9.3, -2], [10.6, 2, soft], [12.9, 2], [13.9, 8, soft], [16.4, 8], [17.8, 2, soft]]);
    h.x = T(t, [[.8, 0], [2.3, -12, heavy], [3.6, -12, soft], [POP, -20, soft], [POP + .42, -6, quick], [POP + 1.8, 0, soft]]);
    p.x = T(t, [[3, 0], [4.2, -12, soft], [POP, -12], [POP + .5, -22, quick], [POP + 2.2, 0, soft]]);
    p.ear.rot = T(t, [[POP, 0], [POP + .2, -14, quick], [POP + 1.2, 0, soft]]);
    p.eye.y = T(t, [[.5, 0], [.9, 7, soft], [2.3, 0, soft], [5.1, 0], [5.6, 7, soft], [9.6, 7], [10.3, 0, soft], [12.8, 0], [13.3, 6, soft], [16.4, 6], [17.2, 0, soft]]);
    p.eye.x = T(t, [[.5, 0], [.9, 8, soft], [2.3, 0, soft], [5.1, 0], [5.6, 8, soft], [9.6, 8], [10.3, 0, soft], [12.8, 0], [13.3, 7, soft], [16.4, 7], [17.2, 0, soft]]);
    p.eye.lid *= T(t, [[1.6, 1], [2.3, .5, soft], [3.2, .5], [3.7, .25, soft], [POP, .25], [POP + .2, 1.35, quick], [POP + 1.3, 1, soft]]);
    p.map = place(p); p.outline = sitting; return p;
  };
  const mouth = t => Capy.mapper(pose(t))(MOUTH, 1);
  const SX = mouth(POP)[0], SY = mouth(POP)[1] + CHAIN; // where the plug sits
  const plug = t => { const m = mouth(t), w = swing(t) * Math.PI / 180, hang = [m[0] + Math.sin(w) * CHAIN, m[1] + Math.cos(w) * CHAIN]; if (t >= POP + .42) return hang; const k = K.smooth(POP, POP + .42, t); return K.mix([SX, SY], hang, k); };
  const ring = (t, t0, amp, x0) => x => { const r = Math.hypot(x - x0, 40) - 40, s = t - t0 - r / 240; return s <= 0 ? 0 : amp * Math.exp(-r / 240) * K.smooth(0, .25, s) * Math.exp(-2 * s) * Math.sin(2 * Math.PI * .9 * s); };
  const G = 1400, HANG = .7;
  return { duration: END, phases: { pull: [0, 11], wait: [11, END] },
    markup: (u, night) => { const red = night ? '#7d3038' : '#c94f3d';
      return Capy.markup(u, { back: `<path id="${u}-chain" fill="none" stroke="${night ? '#8291b8' : '#8d8a80'}" stroke-width="10" stroke-linecap="round" stroke-dasharray="0 13.9"/><g id="${u}-plug"><path fill="${red}" d="M-24 0H24A6 6 0 0 1 30 7L25 26A7 7 0 0 1 18 31H-18A7 7 0 0 1 -25 26L-30 7A6 6 0 0 1 -24 0Z"/>${night ? `<path fill="${N.warm}" d="M15 0H24A6 6 0 0 1 30 7L25 26A7 7 0 0 1 18 31H9C14 21 16 10 15 0Z"/>` : ''}</g><g id="${u}-drip"><path fill="${night ? '#8fa9d8' : Capy.C.water}" d="M0 -17C2 -10 8 -6 8 1A8 8 0 0 1 -8 1C-8 -6 -2 -10 0 -17Z"/></g>`,
        [night ? 'top' : 'front']: `<ellipse id="${u}-hole" fill="${night ? '#0b1226' : '#5e4c38'}" ${night ? 'stroke="#345486" stroke-width="5"' : ''} cx="${SX.toFixed(1)}" cy="${LINE + BOTTOM + (night ? 20 : 8)}" rx="34" ry="9"/>` }, night); },
    rig: ($, night) => t => {
      const p = pose(t), D = fall(t), W = p.water.parts, flow = T(t, [[POP, 0], [POP + .9, 1, soft], [7.6, 1], [9.5, 0, soft]]);
      const dip = ring(t, 2.0, 7, 715), pop = ring(t, POP + .05, -15, SX), calm = K.smooth(7, 5.5, t), L = LINE + D;
      const w = x => (dip(x) + pop(x)) * calm + 20 * flow * Math.exp(-(((x - SX) / 75) ** 2));
      p.water.wave = x => D + w(x);
      // day: the rows go to the hole one after another; the last one stays as two puddles
      const shrink = (q, k) => { const b = Capy.WATER[q], len = b.right - b.left; W[q].left = (W[q].left || 0) + (len - 40) * k; };
      const reach = T(t, [[1.2, 0], [2.2, 1, soft], [3, 1], [POP, .4, soft], [POP + 1.2, 0, soft]]);
      W['ripple-1'].right = 34 * reach; W['dash-3'].x = 34 * reach;
      const away = (a, b) => T(t, [[a, 0], [b, 1, bez(.5, 0, .85, .75)]]);
      const r2 = away(4.8, 6.7), r3 = away(5.3, 7.1), d3 = away(POP - .1, POP + .6), set = (q, k, y, fade) => { W[q].opacity *= 1 - K.smooth(fade, 1, k); W[q].y = y; };
      const dry = T(t, [[7.6, 0], [10, 1, soft]]); W['ripple-1'].left = 46 * dry; W['ripple-1'].right += -22 * dry; W['ripple-1'].y = 16 * K.smooth(BOTTOM - 50, BOTTOM, D);
      shrink('ripple-2', r2); W['ripple-2'].right = (SX - 758) * r2; set('ripple-2', r2, -.2 * D, .88);
      W['dash-3'].scale *= 1 - .7 * d3; set('dash-3', d3, 0, .4);
      // the third row too, the left half first; the surface itself ends as the puddle it sits in
      for (const [q, k] of [['dash-1', r3], ['dash-2', away(5.7, 7.25)]]) { shrink(q, k); W[q].right = (SX - Capy.WATER[q].right) * k * (q === 'dash-1' ? 1 : .7); if (q === 'dash-1') W[q].right = (560 - 562) * k; set(q, k, -.27 * D, .88); }
      for (const q in W) W[q].opacity = K.mix(W[q].opacity, 1, W[q].opacity > .55 ? T(t, [[POP, 0], [POP + .8, 1, soft]]) : 0);
      const at = Capy.draw($, p, night);
      if (night) { // the reflections keep their place between the surface and the bottom
        const f = (785 - L) / (785 - LINE); [640, 666, 693, 718, 742, 643, 645, 674, 702, 728].forEach((y, i) => { const own = i > 4, x = [0, -12, 8, -10, 0][i] + Capy.LAMPX, X = own ? [630, 430, 486, 440, 492][i - 5] + p.x : x; $('barat' + i).setAttribute('transform', `translate(${X.toFixed(2)} ${(L + (y - LINE) * f + w(X) * .5).toFixed(2)}) scale(1 ${(.35 + .65 * f).toFixed(3)})`); });
        $('lampat').setAttribute('transform', `translate(0 ${(D + w(Capy.LAMPX) * .8).toFixed(2)})`); }
      const m = at(MOUTH, 1), q = plug(t), has = t > 2.5 ? 1 : 0, F = (x, y) => `${(x - p.x).toFixed(2)} ${(y - p.y).toFixed(2)}`, ang = -Math.atan2(q[0] - m[0], q[1] - m[1]) * 180 / Math.PI;
      // before it is pulled the chain is slack under the water, out of sight
      $('chain').setAttribute('opacity', has); $('plug').setAttribute('opacity', has); $('chain').setAttribute('d', `M${F(...q)}L${F(...m)}`);
      $('plug').setAttribute('transform', `translate(${F(...q)}) rotate(${ang.toFixed(2)})`);
      const open = K.smooth(BOTTOM - 34, BOTTOM - 4, D); $('hole').setAttribute('transform', `translate(${(SX * (1 - open)).toFixed(1)} ${((LINE + BOTTOM + 8) * (1 - open)).toFixed(1)}) scale(${open.toFixed(3)})`); $('hole').setAttribute('opacity', open > .01 ? 1 : 0);
      const s = t - DRIP, top = q[1] + 31 + 6, y = s < HANG ? top + 8 * K.smooth(0, HANG, s) : top + 8 + G * (s - HANG) ** 2 / 2, on = s > 0 && y < LINE + BOTTOM - 4 ? 1 : 0;
      $('drip').setAttribute('transform', `translate(${F(q[0], on ? y : top)}) scale(${on ? K.smooth(0, HANG * .8, s).toFixed(3) : 0})`);
    } };
})();
