// Other heads (1 to 3) come up from the water in two goes, they and ours look at each other, each blinks once, and they go back down.
// `count`: how many.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io } = Capy, D = 10, TUCK = 125;
  // a wave born at x0 at t0: it bends the surface there by `amp` (+ down), runs outwards and is dead after `life`
  const wave = (x, t, t0, x0, amp, life = 1.8, len = 260) => { const s = t - t0; if (s <= 0 || s >= life) return 0;
    const d = Math.abs(x - x0), c = len * .7;
    return amp * smooth(0, .22, s) * Math.exp(-3 * s / life) * smooth(life, life * .55, s) * smooth(c * s + len * .3, c * s - len * .3, d) * Math.cos(2 * Math.PI * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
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
  // room made by ours and when, and each head: where its chin is, its size, how much later it moves, how far out it comes, where it looks. The third comes up behind its back
  const CAST = { 1: [-84, 1, [[717, .5, 0, 1, -1]]], 2: [-118, 1.2, [[730, .43, 0, 1, -1], [608, .36, .7, .8, -1]]], 3: [-70, .9, [[742, .37, 0, 1, -1], [633, .35, .55, .9, -1], [180, .3, 1.15, 1, 1]]] };
  const heads = count => { const [ROOM, GIVE, ALL] = CAST[Math.min(3, Math.max(1, count))];
    const chin = (t, s, out) => { const up = track(t, [[.9, 0], [2.2, .52, 'sine'], [3.1, .5], [4.5, 1, 'sine'], [5.1, .97, 'sine'], [7, .97], [7.35, 1, 'sine'], [8.8, 0, 'sine']]); return 623 + 205 * s - up * (26 + 205 * s) * out; };
    const blink = (t, b) => track(t, [[b, 0], [b + .35, 1, 'sine'], [b + .6, 1], [b + 1.05, 0, 'sine']]);
    return { duration: D,  phases: { rise: [0, 5.1], look: [5.1, 7], leave: [7, D] },
      markup: (u, night) => Capy.markup(u, { back: ALL.map((_, i) => palMarkup(u, 'pal' + i, night, night ? Capy.N.dark : Capy.C.body)).join('') }, night),
      rig: ($, night) => t => {
        const p = Capy.idle(t, { bob: 5, ripple: 5, blinks: [] }), W = p.water.parts;
        const see = track(t, [[1.7, 0], [2.3, 1, 'sine'], [8, 1], [8.9, 0, 'sine']]), bow = track(t, [[2.2, 0], [4, 1, 'sine'], [8, 1], [9.6, 0, 'sine']]);
        p.eye.x = 9 * see; p.eye.y = 11 * see; p.eye.lid = 1 - .9 * blink(t, 5.7);
        p.head.rot = 10 * bow; p.head.y = 9 * bow; p.head.x = -10 * bow; p.x = ROOM * track(t, [[GIVE, 0], [GIVE + 2.6, 1, 'sine'], [7.9, 1], [9.9, 0, 'sine']]);
        p.ear.rot = track(t, [[1.5, 0], [1.75, -9, io], [3.6, -9], [4.6, 0, io]]);
        const open = track(t, [[.3, 0], [1.6, 1, 'sine'], [8.1, 1], [9.9, 0, 'sine']]);
        W['ripple-1'].right = 112 * open; W['dash-3'].x = 92 * open; W['ripple-1'].left = .6 * p.x - (ALL[2] ? 42 * open : 0); W['ripple-2'].right = 40 * open; W['dash-2'].x = 26 * open;
        p.water.wave = x => ALL.reduce((a, [X, s, late]) => a + 2 * s * (wave(x, t, 1.25 + late, X, -9) + wave(x, t, 3.3 + late, X, -8, 2.2) + wave(x, t, 7.95 + late * .3, X, 10, 2.1)), 0);
        Capy.draw($, p, night);
        ALL.forEach(([X, s, late, out, side], i) => { const a = t - mix(late, late * .3, smooth(5.2, 6.6, t)), e = 6.5;
          palDraw($, 'pal' + i, night, p, { x: X, y: chin(a, s, out), s, side, rot: track(a, [[3.2, 0], [4.9, -9, 'sine'], [7, -9], [8, 0, 'sine']]), lid: 1 - .9 * blink(t, 4.7 + late * .5),
            ear: i ? 0 : track(t, [[e, 0], [e + .14, -12, io], [e + .3, 5, io], [e + .5, 0, io]]) }); });
      } }; };
  return Object.assign(heads(1), { of: heads });
})();
