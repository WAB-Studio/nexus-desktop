// The theme goes dark: dusk falls over the day drawing, a paper lantern drifts in unlit, and when it lights the night look is there. Once: 0 is the day's still drawing, the end is the night's. Both looks are in it, so `night` changes nothing.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth } = K, { io, N, LAMPX } = Capy, D = 7, LIT = 3.9, TAU = 2 * Math.PI;
  const OUT = { lamp: '#8d7f6c', line: '#6b5a4a', wood: '#46302a' };
  return { duration: D, day: true, phases: { dusk: [0, 3.2], light: [3.2, D] },
    markup: u => {
      const day = Capy.markup(u + '-d', {}, false); let n = Capy.markup(u + '-n', {}, true);
      // the halo and the lit lantern are told apart, to light them
      n = n.replace(`<circle cx="${LAMPX}" cy="562" r="190"`, `<circle id="${u}-halo" cx="${LAMPX}" cy="562" r="190"`).replace(/(<g id="[^"]*-n-lamp">)([\s\S]*?)(<\/g><\/g>)/, (_, a, b, c) => `${a}${b.replaceAll(N.lamp, OUT.lamp).replaceAll(N.warm, OUT.line).replaceAll(N.wood, OUT.wood)}<g id="${u}-glow">${b}</g>${c}</g>`).replace(`<g id="${u}-n-lampat">`, `<g id="${u}-drift"><g id="${u}-n-lampat">`);
      return `<g id="${u}-day">${day}</g><g id="${u}-night">${n}</g>`;
    },
    rig: $ => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [] }); p.y *= smooth(D, D - .8, t);
      const look = track(t, [[1.7, 0], [2.15, 1, io], [LIT + .9, 1], [6, 0, io]]), lit = track(t, [[LIT, 0], [LIT + .12, .55, 'out2'], [LIT + .26, .35, io], [LIT + .9, 1, io]]), nod = track(t, [[1.9, 0], [3, 1, io], [LIT + .1, 1], [LIT + .5, .4, io], [LIT + .9, .4], [6.5, 0, io]]);
      p.eye.x = 15 * look; p.eye.y = 9 * look; p.head.rot = 4 * nod; p.head.y = 7 * nod;
      p.eye.lid = track(t, [[.5, 1], [.7, .12, io], [1.05, 1, io], [LIT + .03, 1], [LIT + .15, .15, io], [LIT + .5, .15], [LIT + 1.2, 1, io]]);
      const x = 190 * (1 - track(t, [[1.5, 0], [3.6, 1, k => 1 - (1 - k) ** 2.6]])), wave = s => s <= 0 ? 0 : 3.5 * Math.sin(TAU * s / 1.3) * Math.exp(-1.3 * s);
      p.water.wave = X => wave(t - 2.5 - Math.abs(X - LAMPX) / 330) * smooth(6.5, 5, t);
      Capy.draw(n => $('d-' + n), p, false); Capy.draw(n => $('n-' + n), p, true);
      const dusk = track(t, [[.2, 0], [2.6, 1, io]]); $('night').setAttribute('opacity', dusk.toFixed(3)); $('day').setAttribute('opacity', dusk >= 1 ? 0 : 1); $('d-water').setAttribute('opacity', smooth(1, .25, t).toFixed(3)); // one water at a time
      $('drift').setAttribute('transform', `translate(${x.toFixed(2)} 0) rotate(${(2.5 * Math.sin(TAU * (t - .9) / 2.2) * smooth(1.5, 2.1, t) * smooth(5, 3, t)).toFixed(2)} ${LAMPX} 620)`);
      $('glow').setAttribute('opacity', lit.toFixed(3)); $('halo').setAttribute('r', (190 * track(t, [[LIT + .05, 0], [LIT + 1.3, 1.04, io], [LIT + 1.9, 1, io]])).toFixed(1));
      $('n-light').setAttribute('opacity', track(t, [[LIT + .15, 0], [LIT + 1, 1, io]]).toFixed(3));
      // the reflections light from the lantern down; the last one is the animal's
      for (let i = 0; i < 6; i++) $('n-bar' + i).setAttribute('opacity', track(t, [[LIT + .15 + .13 * i, 0], [LIT + .75 + .13 * i, 1, io]]).toFixed(3));
      for (let i = 6; i < 10; i++) $('n-bar' + i).setAttribute('opacity', smooth(1.1, 2.2, t).toFixed(3));
      for (let i = 0; i < 3; i++) $('n-fly' + i).setAttribute('opacity', track(t, [[LIT + .9 + .35 * i, 0], [LIT + 1.7 + .35 * i, 1, io]]).toFixed(3));
    } };
})();
