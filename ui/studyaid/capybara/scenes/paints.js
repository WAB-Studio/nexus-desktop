// It fetches a brush from the water and dips it in three rows of the river: each takes its colour, and the current carries it away.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const T = K.track, { bez, N, C, LINE } = Capy, soft = bez(.37, 0, .63, 1), heavy = bez(.5, 0, .4, 1), IN = 4.5, LOOP = 16, OUT = 3.5, D = IN + LOOP + OUT;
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
  const MOUTH = [724, 434], LEN = 186, ROWS = [621, 675, 728], DAB = [1.5, 5.3, 9.1], WASH = [12, 12.7, 13.4]; // in the time of the loop: when the brush touches each row, when its colour starts to leave
  const DAY = ['#c94f3d', '#f2bf4a', '#46609a'], NIGHT = ['#bd5145', '#d6a040', '#5f8bd6'];
  const UP = [744, 590], DEEP = [716, 776], GRAB = 2.4, DROP = IN + LOOP + 1.65, WET = .95; // WET: how long the brush stays in
  // The point of the brush: up and waiting, or down in a row, where it draws back a little.
  const point = l => { for (let i = 0; i < 3; i++) { const s = l - DAB[i], y = ROWS[i] + 48; if (s > -1.3 && s < WET + 1.35) return [T(s, [[-1.3, UP[0]], [0, 748, soft], [WET, 690, soft], [WET + 1.35, UP[0], soft]]), T(s, [[-1.3, UP[1]], [.12, y, soft], [WET, y, soft], [WET + 1.35, UP[1], soft]])]; } return UP; };
  const tip = t => t < IN ? T(t, [[GRAB, DEEP], [4.3, UP, soft]]) : t > IN + LOOP ? T(t, [[IN + LOOP + .1, UP], [DROP, DEEP, heavy]]) : point(t - IN);
  const holds = t => t > GRAB && t < DROP;
  const low = l => DAB.reduce((m, d, i) => Math.max(m, T(l, [[d - 1.3, 0], [d + .1, [.45, .7, 1][i], soft], [d + WET, [.45, .7, 1][i]], [d + WET + 1.35, 0, soft]])), 0);
  const pose = t => {
    const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [IN + 4.1, IN + 12.6, IN + 14.9] }), h = p.head, l = t - IN, q = tip(Math.min(Math.max(t, GRAB), DROP)), end = IN + LOOP;
    const dip = low(l), down = T(t, [[.7, 0], [GRAB, 1, heavy], [GRAB + .1, 1], [4.2, 0, soft], [end + .1, 0], [DROP, 1, heavy], [DROP + .1, 1], [D - .15, 0, soft]]);
    const armed = T(t, [[2.5, 0], [4.3, 1, soft], [end + .1, 1], [DROP, 0, soft]]);
    h.rot = 17 * down - 6 * armed + 19 * dip; h.x = -12 * down - 10 * dip + .3 * (q[0] - 742) * K.clamp(dip * 2);
    p.map = place(p); p.outline = outline;
    const m0 = Capy.mapper(p)(MOUTH, 1), ang = Math.asin(K.clamp((q[0] - m0[0]) / LEN, -.5, .5)), reach = q[1] - LEN * Math.cos(ang) - m0[1];
    h.y = holds(t) ? reach : T(t, [[.7, 0], [GRAB, 1, heavy]]) * T(t, [[DROP, 1], [DROP + .1, 1], [D - .15, 0, soft]]) * reach;
    // it looks where it paints, then along the colour as it runs
    const see = T(l, [[0, 0], [.8, 1, soft], [11, 1], [12.4, 0, soft]]), along = DAB.reduce((m, d) => Math.max(m, T(l, [[d + WET + .2, 0], [d + WET + 1, 1, soft], [d + WET + 1.7, 1], [d + WET + 2.3, 0, soft]])), 0);
    p.eye.y = 8 * see; p.eye.x = (8 - 18 * along) * see; p.eye.lid *= 1 - .4 * dip - .5 * down; p.ang = ang; return p;
  };
  const ring = (t, t0, amp, x0) => x => { const r = Math.hypot(x - x0, 40) - 40, s = t - t0 - r / 240; return s <= 0 ? 0 : amp * Math.exp(-r / 220) * K.smooth(0, .25, s) * Math.exp(-2 * s) * Math.sin(2 * Math.PI * .9 * s); };
  // The colour of a row: from where the brush is it runs with the current, and later the clean water pushes it out. 0 at the brush's end, 1 at the far one.
  const run = (i, l) => [T(l, [[WASH[i], 0], [WASH[i] + 2.4, 1, bez(.4, 0, .5, 1)]]), T(l, [[DAB[i] + .1, 0], [DAB[i] + 2.5, 1, bez(.3, 0, .35, 1)]])];
  const SPAN = [[200, 860], [255, 800], [330, 800]], PARTS = [['ripple-1', 'dash-3'], ['ripple-2'], ['dash-1', 'dash-2']], GLOW = [[300, 740, 641, 10], [330, 742, 684, 10], [390, 740, 736, 9]];
  const LENS = (x, y, a, h) => `M${x - a} ${y}C${x - a * .6} ${y - h * 1.25} ${x + a * .5} ${y - h * 1.35} ${x + a} ${y}C${x + a * .6} ${y + h * 1.35} ${x - a * .5} ${y + h * 1.25} ${x - a} ${y}Z`;
  return { duration: D, phases: { start: [0, IN], paint: [IN, IN + LOOP], stop: [IN + LOOP, D] },
    markup: (u, night) => { const wood = night ? ['#6b3a26', N.warm, '#8291b8'] : ['#7c4b28', '#96603a', '#b9b5a8'];
      const brush = (id, from) => `<g id="${u}-${id}"><path fill="${wood[0]}" d="M-7 ${from}H7L8 130H-8Z"/><path fill="${wood[1]}" d="M2.5 ${from}H7L8 130H2.5Z"/><path id="${u}-${id}hair" d="M-9 140C-19 154 -12 170 1 186C13 170 19 154 9 140Z"/><path fill="${wood[2]}" d="M-9 126H9V144H-9Z"/></g>`;
      // each row again over the brush that is in it: the brush goes into the water, not in front of it
      const rows = ROWS.map((y, i) => `<clipPath id="${u}-dry${i}"><rect x="100" y="0" width="860" height="${y}"/></clipPath><g clip-path="url(#${u}-dry${i})">${brush('in' + i, [50, 40, 30][i])}</g>` + (night
        ? `<path id="${u}-glow${i}" fill="${NIGHT[i]}"/><path id="${u}-cut${i}" fill="#2c4a80" d="${LENS(0, 0, 34, 5)}"/>`
        : PARTS[i].map(q => `<path id="${u}-${q}-2" fill="${C.water}"/>`).join('') + `<clipPath id="${u}-run${i}"><rect id="${u}-win${i}" y="${y - 25}" height="50" rx="23"/></clipPath><g clip-path="url(#${u}-run${i})" fill="${DAY[i]}" stroke="${DAY[i]}" stroke-width="2">${PARTS[i].map(q => `<path id="${u}-${q}-3"/>`).join('')}</g>`)).join('');
      return Capy.markup(u, { back: brush('held', -10), top: rows }, night); },
    rig: ($, night) => { const INK = night ? NIGHT : DAY; return t => {
      const p = pose(t), l = t - IN, W = p.water.parts, rings = [ring(t, 2.1, 7, 712), ring(t, DROP - .3, 7, 712), ...DAB.map((d, i) => ring(l, d - .05, [7, 9, 12][i], 735))], calm = K.smooth(D, D - 1.2, t); p.water.wave = x => rings.reduce((s, f) => s + f(x), 0) * calm;
      const reach = T(t, [[1.2, 0], [2.3, 1, soft], [DROP + .2, 1], [D - .1, 0, soft]]); W['ripple-1'].right = 44 * reach; W['dash-3'].x = 44 * reach; W['dash-2'].right = 66 * reach; W['ripple-2'].right = 8 * reach;
      const live = T(l, [[0, 0], [1, 1, soft], [LOOP - 1, 1], [LOOP, 0, soft]]); for (const q in W) W[q].opacity = K.mix(W[q].opacity, 1, live); // full colour while it paints
      const at = Capy.draw($, p, night), m = at(MOUTH, 1), turn = `rotate(${(-p.ang * 180 / Math.PI).toFixed(2)})`, has = holds(t) ? 1 : 0;
      // the next colour shows when it comes out: the change happens under the water
      const hair = INK[DAB.filter(d => l > d + .5).length % 3]; $('held').setAttribute('transform', `translate(${(m[0] - p.x).toFixed(2)} ${(m[1] - p.y).toFixed(2)}) ${turn}`); $('held').setAttribute('opacity', has); $('heldhair').setAttribute('fill', hair);
      ROWS.forEach((y, i) => { const on = l > DAB[i] - 1.3 && l < DAB[i] + WET + 1.35 ? 1 : 0; $('in' + i).setAttribute('transform', `translate(${m[0].toFixed(2)} ${m[1].toFixed(2)}) ${turn}`); $('in' + i).setAttribute('opacity', on); $('in' + i + 'hair').setAttribute('fill', hair);
        const [a, b] = run(i, l), gone = b <= 0 || a >= 1;
        if (night) { const [x0, x1, yy, h] = GLOW[i], left = K.mix(x1, x0, b), right = K.mix(x1, x0, a), half = (right - left) / 2; $('glow' + i).setAttribute('d', LENS(+((left + right) / 2).toFixed(1), yy, +half.toFixed(1), +(h * Math.min(1, half / 60)).toFixed(2)));
          const c = T(l - DAB[i], [[-.25, 0], [.2, 1, soft], [WET + .3, 1], [WET + 1.1, 0, soft]]), g = T(l - DAB[i], [[-.25, .6], [WET + 1.1, 1.5, soft]]); $('cut' + i).setAttribute('transform', `translate(${(m[0] + Math.tan(p.ang) * (y - m[1])).toFixed(1)} ${y}) scale(${(c * g).toFixed(3)} ${c.toFixed(3)})`); }
        else { const [x0, x1] = SPAN[i], left = K.mix(756, x0 - 30, b), right = K.mix(K.mix(752, x1 + 30, K.clamp(b * 2.5)), x0 - 30, a); $('win' + i).setAttribute('x', left.toFixed(1)); $('win' + i).setAttribute('width', gone ? 0 : Math.max(0, right - left).toFixed(1)); }
        if (!night) for (const q of PARTS[i]) for (const n of ['-2', '-3']) for (const k of ['d', 'transform', 'opacity']) $(q + n).setAttribute(k, $(q).getAttribute(k)); });
    }; } };
})();
