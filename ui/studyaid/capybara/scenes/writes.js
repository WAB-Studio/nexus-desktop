// It fetches a pencil from the water and writes on the blank page that the current brings; when it lifts the pencil the current takes the page away, and the next one comes.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const T = K.track, { bez, N } = Capy, soft = bez(.37, 0, .63, 1), heavy = bez(.5, 0, .4, 1), IN = 4.5, LOOP = 16, OUT = 3.5, D = IN + LOOP + OUT;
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
  const MOUTH = [724, 434], LEN = 150, HALF = [50, 64], TALL = 46, ROWS = [.2, .5, .8], ENDS = [.8, .8, .3], WRITE = [[2.9, 4.5], [5, 6.6], [7.1, 8.3]]; // three lines on each page, in the time of the loop
  const SPOT = [730, 664];
  // The page on the water, seen from above and in front. u from -1 to 1 along it, v from 0 (far edge) to 1.
  const on = ([x, y], u, v) => [x + u * K.mix(HALF[0], HALF[1], v), y + (v - .5) * TALL];
  // l: time since the page appears. It comes with the current, stops under the pencil, goes on.
  const place0 = l => [T(l, [[0, 856], [2.6, SPOT[0], bez(.25, .1, .35, 1)], [9.1, SPOT[0]], [15.9, 250, bez(.42, 0, .75, .9)]]), T(l, [[0, 722], [2.6, SPOT[1], bez(.25, .1, .35, 1)], [9.1, SPOT[1]], [11.6, 704, soft], [15.9, 722, soft]])];
  const float = (l, t) => { const q = place0(l), free = 1 - K.smooth(2, 2.7, l) * K.smooth(9.6, 8.8, l); return [q[0], q[1] + 4 * free * Math.sin(Math.PI * t)]; };
  const shown = l => K.smooth(0, .6, l) * K.smooth(15.8, 14.2, l);
  const inked = (i, l) => { const [a, b] = WRITE[i]; return T(l, [[a, 0], [b, 1, bez(.3, .1, .7, .9)]]); };
  // where the point of the pencil is, l in the loop
  const point = l => { const at = (i, k) => on(SPOT, -.8 + (ENDS[i] + .8) * k, ROWS[i]), up = [742, 566]; // up: waiting
    if (l < 2.2 || l > 9.3) return up;
    if (l < WRITE[0][0]) return K.mix(up, at(0, 0), soft((l - 2.2) / (WRITE[0][0] - 2.2)));
    for (let i = 0; i < 3; i++) { if (l <= WRITE[i][1]) return at(i, inked(i, l)); if (i < 2 && l < WRITE[i + 1][0]) { const k = (l - WRITE[i][1]) / (WRITE[i + 1][0] - WRITE[i][1]), q = K.mix(at(i, 1), at(i + 1, 0), soft(k)); return [q[0], q[1] - 20 * Math.sin(Math.PI * k) ** 2]; } }
    return K.mix(at(2, 1), up, soft((l - WRITE[2][1]) / (9.3 - WRITE[2][1]))); };
  const GRAB = 2.4, DROP = IN + LOOP + 1.65, DEEP = [716, 742];
  const tip = t => t < IN ? T(t, [[GRAB, DEEP], [4.2, [742, 566], soft]]) : t > IN + LOOP ? T(t, [[IN + LOOP + .1, [742, 566]], [DROP, DEEP, heavy]]) : point(t - IN);
  const holds = t => t > GRAB && t < DROP;
  const pose = t => {
    const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [IN + 1.2, IN + 10.9, IN + 14.6] }), h = p.head, l = t - IN, q = tip(Math.min(Math.max(t, GRAB), DROP)), end = IN + LOOP;
    const write = T(l, [[2.1, 0], [2.9, 1, soft], [8.3, 1], [9.4, 0, soft]]), down = T(t, [[.7, 0], [GRAB, 1, heavy], [GRAB + .1, 1], [4.2, 0, soft], [end + .1, 0], [DROP, 1, heavy], [DROP + .1, 1], [D - .15, 0, soft]]);
    const armed = T(t, [[2.5, 0], [4.3, 1, soft], [end + .1, 1], [DROP, 0, soft]]); // the head a little up while it waits with the pencil
    h.rot = 17 * down - 4 * armed + 11 * write; h.x = -12 * down - 6 * write + .5 * (q[0] - 730) * write;
    p.map = place(p); p.outline = outline;
    const ang = m => Math.asin(K.clamp((q[0] - m[0]) / LEN, -.5, .5)), m0 = Capy.mapper(p)(MOUTH, 1), reach = q[1] - LEN * Math.cos(ang(m0)) - m0[1];
    h.y = holds(t) ? reach : T(t, [[.7, 0], [GRAB, 1, heavy]]) * T(t, [[DROP, 1], [DROP + .1, 1], [D - .15, 0, soft]]) * reach;
    const look = T(l, [[-.9, 0], [-.3, 1, soft], [1.9, .6, soft], [2.6, 1, soft], [8.5, 1], [10, .9, soft], [11.4, 0, soft], [15.1, 0], [15.7, 1, soft], [16, .985], [17.2, 0, soft]]); p.eye.y = 8 * look; p.eye.x = T(l, [[-.9, 0], [-.3, 10, soft], [2.6, 5, soft], [8.6, 5], [10, -8, soft], [11.4, 0, soft], [15.1, 0], [15.7, 10, soft], [16, 9.85], [17.2, 0, soft]]); // to the next page before it comes
    p.eye.lid *= 1 - .45 * write - .5 * down;
    p.ang = ang(m0); return p;
  };
  const ring = (t, t0, amp) => x => { const r = Math.hypot(x - 712, 40) - 40, s = t - t0 - r / 240; return s <= 0 ? 0 : amp * Math.exp(-r / 220) * K.smooth(0, .25, s) * Math.exp(-2 * s) * Math.sin(2 * Math.PI * .9 * s); };
  const PAPER = { day: ['#e9d9ab', '#c4ae78', '#6d5f45'], night: ['#a9a08f', '#5b6079', '#2a3050'] };
  return { duration: D, phases: { start: [0, IN], write: [IN, IN + LOOP], stop: [IN + LOOP, D] },
    markup: (u, night) => { const [face, edge, ink] = PAPER[night ? 'night' : 'day'], poly = dy => { const q = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([a, b]) => on([0, 0], a, b)); return `M${q.map(([x, y]) => `${x} ${y + dy}`).join('L')}Z`; };
      const page = `<g id="${u}-page"><path d="${poly(8)}" fill="${edge}" stroke="${edge}" stroke-width="8" stroke-linejoin="round"/><path d="${poly(0)}" fill="${face}" stroke="${face}" stroke-width="8" stroke-linejoin="round"/>${ROWS.map((_, i) => `<path id="${u}-ink${i}" stroke="${ink}" stroke-width="7" stroke-linecap="round" fill="none"/>`).join('')}</g>`;
      const c = night ? ['#a5722c', N.warm, '#c9a877', '#0f1730'] : ['#eeb03a', '#d6932a', '#ecd6a9', '#3b352c'];
      const pencil = (id, from) => `<g id="${u}-${id}"><path fill="${c[0]}" d="M-11 ${from}H11V114H-11Z"/><path fill="${c[1]}" d="M4 ${from}H11V114H4Z"/><path fill="${c[2]}" d="M-11 113H11L2.6 143H-2.6Z"/><path fill="${c[3]}" d="M-3.3 141H3.3L1.5 148Q0 151 -1.5 148Z"/></g>`;
      return Capy.markup(u, { back: pencil('held', -12), top: page + pencil('near', 52) }, night); },
    rig: ($, night) => t => {
      const p = pose(t), l = t - IN, a = ring(t, 2.1, 7), b = ring(t, DROP - .3, 7), calm = K.smooth(D, D - 1.2, t), W = p.water.parts; p.water.wave = x => (a(x) + b(x)) * calm;
      const reach = T(t, [[1.2, 0], [2.3, 1, soft], [DROP + .2, 1], [D - .1, 0, soft]]); W['ripple-1'].right = 34 * reach; W['dash-3'].x = 34 * reach;
      const at = Capy.draw($, p, night), m = at(MOUTH, 1), turn = `rotate(${(-p.ang * 180 / Math.PI).toFixed(2)})`, has = holds(t) ? 1 : 0, clear = l >= 0 && l < LOOP ? 1 : 0;
      $('held').setAttribute('transform', `translate(${(m[0] - p.x).toFixed(2)} ${(m[1] - p.y).toFixed(2)}) ${turn}`); $('held').setAttribute('opacity', has);
      $('near').setAttribute('transform', `translate(${m[0].toFixed(2)} ${m[1].toFixed(2)}) ${turn}`); $('near').setAttribute('opacity', clear);
      { const c = K.clamp(l, 0, 15.9), q = float(c, t); $('page').setAttribute('opacity', shown(c).toFixed(3)); $('page').setAttribute('transform', `translate(${q[0].toFixed(2)} ${q[1].toFixed(2)})`);
        ROWS.forEach((v, i) => { const k = inked(i, c), A = on([0, 0], -.8, v), B = on([0, 0], -.8 + (ENDS[i] + .8) * k, v), e = $('ink' + i); e.setAttribute('d', `M${A[0].toFixed(1)} ${A[1].toFixed(1)}L${B[0].toFixed(1)} ${B[1].toFixed(1)}`); e.setAttribute('opacity', k > 0 ? 1 : 0); }); }
    } };
})();
