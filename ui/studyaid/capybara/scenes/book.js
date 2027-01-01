// Another capybara comes up with a book on its head, lets it slide down to the water and pushes it over. Ours lifts the cover with its snout, reads, and keeps the book.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io, C, N } = Capy, D = 12, TUCK = 130, S = .4, HALF = 142 * S, LEN = 84, THICK = 22, REST = 699, BASE = 603, ROOM = -140, SLIP = 3.35, WET = 4.15, LIFT = 6.55, FALL = 7.3, AWAY = 9.7;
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
  // Another capybara: the same animal, smaller, with its own pose. side -1 looks left; (x, y) is where its chin goes. Its light stays on the lantern's side.
  const SKIN = K.parse(DRAWING.body.replace('V625H298V599', 'V690H298V599'), 2), LITBACK = K.parse('M250 700L326 700C330 596 352 524 396 494C430 470 468 456 494 448C496 410 500 372 520 344C512 336 500 322 498 268L420 250L250 400Z', 2), LITFACE = K.parse('M800 322L757 322C742 344 738 372 734 398C728 424 704 436 672 444C656 448 645 462 643 486C641 536 622 576 588 614C570 634 560 650 556 700L720 700L720 500L800 480Z', 2);
  for (const shape of [SKIN, LITBACK, LITFACE]) for (const seg of shape) for (const q of seg.slice(1)) q[1] += TUCK * (1 - Capy.headness(q)) * smooth(520, 400, q[0]); // how deep its back swims
  const palMarkup = (u, id, night, fill) => `<g id="${u}-${id}"><path id="${u}-${id}body" fill="${fill}"/>${night ? `<clipPath id="${u}-${id}cut"><path id="${u}-${id}line"/></clipPath><g clip-path="url(#${u}-${id}cut)"><path id="${u}-${id}light" fill="${Capy.N.warm}"/></g>` : ''}<path id="${u}-${id}eye" fill="${night ? Capy.N.eye : Capy.C.eye}"/></g>`;
  const palDraw = ($, id, night, main, { x, y, s, side, rot = 0, ear = 0, lid = 1 }) => {
    const f = Capy.local({ head: { rot, x: 0, y: 0 }, ear: { rot: ear }, breath: 0 }), body = K.str(K.warp(SKIN, p => f(p)));
    $(id).setAttribute('transform', `translate(${(x - main.x).toFixed(2)} ${(y - main.y).toFixed(2)}) scale(${(s * side).toFixed(4)} ${s.toFixed(4)}) translate(-615 -461)`);
    $(id + 'body').setAttribute('d', body); $(id + 'eye').setAttribute('d', K.str(K.warp(Capy.EYE, ([a, b]) => f([a, 331.85 + (b - 331.85) * lid * 1.25], 1))));
    if (night) { $(id + 'line').setAttribute('d', body); $(id + 'light').setAttribute('d', K.str(K.warp(side < 0 ? LITBACK : LITFACE, p => f(p)))); }
  };
  const settle = (t, to, v, w, z) => { if (t <= 0) return 0; const q = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t); return to * (1 - e * (Math.cos(q * t) + z * w / q * Math.sin(q * t))) + v / q * e * Math.sin(q * t); };
  // the other one: its chin, and how much its head bows
  const other = t => ({ x: track(t, [[2.9, 738], [3.6, 746, 'sine'], [5.1, REST + HALF + 1, 'sine'], [5.4, REST + HALF + 1], [6.7, 758, 'sine']]), y: track(t, [[.5, 745], [2.5, 606, 'sine'], [2.9, 609, 'sine'], [5.5, 609], [7, 712, 'sine']]),
    rot: track(t, [[2.7, 0], [3.1, -3, 'sine'], [3.9, 17, 'sine'], [4.4, 15, 'sine'], [5.2, 4, 'sine'], [5.5, 4], [6.3, 0, 'sine']]), s: S, side: -1 });
  const crown = (t, k) => { const o = other(t), f = Capy.local({ head: { rot: o.rot, x: 0, y: 0 }, ear: { rot: 0 }, breath: 0 }), q = f([k, 280.6], 1); return [o.x - (q[0] - 615) * S, o.y + (q[1] - 461) * S]; };
  // the book's spine end, on the head, down its snout, on the water. Its tilt: of the head while it is there
  const MIDDLE = 622, lies = t => { const a = crown(t, MIDDLE), o = other(t); return [a[0] + LEN / 2, a[1] - 3, -o.rot]; };
  const book = t => { const on = lies(t), o = other(t), k = smooth(SLIP, WET, t) * .5 + .5 * ((Math.max(0, Math.min(1, (t - SLIP) / (WET - SLIP)))) ** 2);
    if (t <= SLIP) return on; const sea = [Math.min(o.x - HALF + 2, REST + 30 * smooth(WET + .9, SLIP, t)), BASE, 0]; const dip = settle(t - WET, 0, 75, 7, .4);
    return [mix(on[0], sea[0], k), mix(on[1], sea[1], k * k) + dip, mix(on[2], 0, smooth(.55, 1, k)) - 9 * Math.sin(Math.PI * k) * smooth(1, .6, k)]; };
  const pose = t => {
    const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [11.2] }), h = p.head, s = k => track(t, k);
    p.x = ROOM * s([[1.2, 0], [4, 1, 'sine'], [AWAY, 1], [11.5, 0, 'sine']]);
    h.y = s([[1.7, 0], [3, 8, 'sine'], [4.6, 8], [6.1, 104, 'sine'], [LIFT, 109, 'sine'], [FALL, 50, 'sine'], [8.1, 28, 'sine'], [AWAY - .3, 28], [11.1, 0, 'sine']]);
    h.rot = s([[1.7, 0], [3, 7, 'sine'], [4.6, 7], [5.9, 9, 'sine'], [LIFT, 9], [FALL, -2, 'sine'], [8.3, 11, 'sine'], [AWAY - .2, 11], [11.1, 0, 'sine']]);
    h.x = s([[LIFT, 0], [FALL, 42, 'sine'], [7.5, 42], [8.6, 0, 'sine']]);
    p.y += s([[4.6, 0], [6.1, 14, 'sine'], [8, 4, 'sine'], [10.6, 0, 'sine']]);
    p.ear.rot = s([[1, 0], [1.2, -11, io], [2.4, 0, io]]);
    p.eye.x = s([[1.1, 0], [1.5, 10, io], [8, 10], [8.2, 3, io], [8.75, 13, 'sine'], [8.9, 3, io], [9.45, 13, 'sine'], [10, 13], [10.6, 0, io]]); p.eye.y = s([[1.1, 0], [1.5, 10, io], [10, 10], [10.6, 0, io]]);
    p.map = place(p); return p;
  };
  // the cover leans on the snout while this lifts it; past the top it falls by itself. 180 is shut, 0 is open on the other side
  const held = t => { const [x, y] = Capy.mapper(pose(t))([754, 436], 1); return Math.min(180, Math.atan2(BASE - THICK * .6 - y, x - REST) * 180 / Math.PI); };
  const A0 = held(FALL), SPEED = (held(FALL) - held(FALL - .02)) / .02;
  const cover = t => t < LIFT - .3 ? 180 : t < FALL ? mix(180, held(t), smooth(LIFT - .3, LIFT + .2, t)) : Math.max(13, A0 + Math.min(-70, SPEED) * (t - FALL) - 230 * (t - FALL) ** 2);
  const n = v => v.toFixed(2), dir = a => [Math.cos(a * Math.PI / 180), -Math.sin(a * Math.PI / 180)];
  const board = a => { const [x, y] = dir(a), w = 4.5; return `M${n(-y * w)} ${n(x * w)}L${n(x * LEN - y * w)} ${n(y * LEN + x * w)}A${w} ${w} 0 0 0 ${n(x * LEN + y * w)} ${n(y * LEN - x * w)}L${n(y * w)} ${n(-x * w)}Z`; };
  // a bunch of pages from the spine to the side its angle says; its thickness passes from one face to the other as it turns. swell: how much it rounds up near the spine
  const pages = (a, fat, swell) => { const [x, y] = dir(a), L = LEN - 7, c = Math.cos(a * Math.PI / 180), up = fat * (1 - c) / 2, low = -fat * (1 + c) / 2, q = (k, m) => `${n(x * L * k + y * m)} ${n(y * L * k + c * m)}`, face = h => [[1, .72], [.72, 1], [.3, swell], [0, .6]].map(([k, m]) => q(k, h * m)), [A, B] = [face(up), face(low)];
    return `M${A[3]}C${A[2]} ${A[1]} ${A[0]}L${B[0]}C${B[1]} ${B[2]} ${B[3]}Z`; };
  return { duration: D, phases: { comes: [0, 5.4], opens: [5.4, 8.1], reads: [8.1, AWAY], keeps: [AWAY, D] },
    markup: (u, night) => Capy.markup(u, { back: `${palMarkup(u, 'pal', night, night ? N.dark : C.body)}<g id="${u}-book"><path id="${u}-under" fill="${night ? '#6d2b33' : '#c9563a'}"/><path id="${u}-left" fill="${night ? '#f0c27c' : '#ead8a9'}"/><path id="${u}-leaf" fill="${night ? '#b98f62' : '#d8bf85'}"/><path id="${u}-cover" fill="${night ? '#8a3a38' : '#b34a30'}"/></g>` }, night),
    rig: ($, night) => t => {
      const p = pose(t), W = p.water.parts, o = other(t), [bx, by, turn] = book(t), away = 170 * track(t, [[AWAY, 0], [11.3, 1, 'sine']]);
      W['ripple-1'].left = .58 * p.x; const wide = track(t, [[.3, 0], [1.5, 1, 'sine'], [9.9, 1], [11.7, 0, 'sine']]); W['ripple-1'].right = 104 * wide; W['dash-3'].x = 88 * wide; W['ripple-2'].right = 40 * wide; W['dash-2'].x = 26 * wide;
      p.water.wave = x => wave(x, t, 1.1, 745, -8, 2) + wave(x, t, WET, 680, 8, 1.8) + wave(x, t, 6.3, 762, 8, 1.8) + wave(x, t, 7.95, 750, 5, 1.5, 200);
      p.outline = outline; Capy.draw($, p, night); palDraw($, 'pal', night, p, { ...o, lid: 1 - .9 * track(t, [[5.15, 0], [5.4, 1, io], [5.55, 1], [5.9, 0, io]]) });
      const a = cover(t), wet = smooth(WET - .2, WET + .2, t);
      $('book').setAttribute('transform', `translate(${n(bx - p.x - away)} ${n(by - p.y + wet * p.water.wave(bx - 30) * .6)}) rotate(${n(turn)})`);
      // shut, the pages lie flat between the covers; open, both halves lean up a little
      const open = smooth(178, 120, a), side = 180 - 13 * open, fat = mix(17, 20, open), swell = mix(1, 1.75, open);
      $('under').setAttribute('d', board(side)); $('left').setAttribute('d', pages(side, fat, swell)); $('leaf').setAttribute('d', pages(Math.min(side, cover(t - .16) + 48 * smooth(FALL + .5, FALL, t)), fat, swell)); $('cover').setAttribute('d', board(a));
      $('cover').setAttribute('transform', `translate(0 ${n(-THICK * smooth(70, 170, a))})`);
    } };
})();
