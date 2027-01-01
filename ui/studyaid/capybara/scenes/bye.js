// It turns to look at you, blinks once, slowly, and lets itself sink. Two bubbles, and the water goes still. It ends on the water alone.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { C, N } = Capy, D = 11, SINK = [5.2, 8.9];
  const BUBBLES = [{ t: 9.15, x: 600, r: 16 }, { t: 9.75, x: 628, r: 11 }], SWELL = .35, HOLD = .6, POP = .16;
  // a wave born at x0 at t0: it bends the surface there by `amp` (+ down), runs outwards and is dead after `life`
  const wave = (x, t, t0, x0, amp, life = 1.8, len = 260) => { const s = t - t0; if (s <= 0 || s >= life) return 0;
    const d = Math.abs(x - x0), c = len * .7;
    return amp * smooth(0, .22, s) * Math.exp(-3 * s / life) * smooth(life, life * .55, s) * smooth(c * s + len * .3, c * s - len * .3, d) * Math.cos(2 * Math.PI * (d - c * .8 * s) / len) * Math.exp(-d / 420); };
  // Head on, the head is narrower. The ear keeps its size.
  const narrow = x => 588 + (x - 615) * .8;
  const turned = (p, k, w) => { const [x, y] = p, e = smooth(352, 334, y) * smooth(546, 526, x), X = mix(narrow(x), x + narrow(500) - 500, e), under = x > 600 ? mix(1, smooth(648, 714, x), smooth(440, 462, y)) : 1; return [mix(x, X, k * w * under), y]; }; // the chest stays where it is, and the chin comes over it
  const dash = (x, y, w, h) => { const r = Math.min(h, w) / 2, n = v => v.toFixed(2), a = `A${n(r)} ${n(h / 2)} 0 0 1 `; return `M${n(x - w / 2 + r)} ${n(y - h / 2)}H${n(x + w / 2 - r)}${a}${n(x + w / 2 - r)} ${n(y + h / 2)}H${n(x - w / 2 + r)}${a}${n(x - w / 2 + r)} ${n(y - h / 2)}Z`; };
  const DOME = ['M-10 0A10 10 0 0 1 10 0V10H-10Z', 'M4 -9.2A10 10 0 0 1 10 0V10H3C6 5 7 -3 4 -9.2Z'];
  return { duration: D, phases: { look: [0, SINK[0]], sink: [SINK[0], 9], still: [9, D] },
    markup: (u, night) => Capy.markup(u, { back: `<circle id="${u}-far" r="22" fill="${night ? N.dark : C.body}"/>`, worn: `<path id="${u}-eye2" fill="${night ? N.eye : C.eye}"/><path id="${u}-nose" fill="${night ? N.eye : C.eye}" opacity="0"/>`,
      front: BUBBLES.map((_, i) => `<g id="${u}-bub${i}"><path fill="${night ? N.water : C.water}" d="${DOME[0]}"/>${night ? `<path fill="${N.warm}" d="${DOME[1]}"/>` : ''}</g>`).join('') }, night),
    rig: ($, night) => t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [] }), W = p.water.parts, calm = smooth(8.5, 10.6, t);
      const k = track(t, [[1, 0], [2.1, 1, 'sine']]), down = track(t, [[SINK[0], 0], [SINK[1], 1, 'sine']]);
      const shut = Math.max(track(t, [[1.05, 0], [1.35, 1, 'sine'], [1.75, 0, 'sine']]), track(t, [[3.5, 0], [3.95, 1, 'sine'], [4.2, 1], [4.75, 0, 'sine']]), track(t, [[5.5, 0], [6.3, 1, 'sine']])), lid = 1 - .88 * shut;
      p.breath = track(t, [[4.2, 0], [5.2, 3, 'sine'], [6.6, 0, 'sine']]);
      p.y += track(t, [[4.2, 0], [5.2, -7, 'sine']]) + 400 * down; p.head.y = -3 * k + track(t, [[2.3, 0], [3.1, 3, 'sine']]);
      for (const n of Capy.PARTS) { W[n].scale = mix(W[n].scale, 1, calm); W[n].opacity = mix(W[n].opacity, 1, calm); }
      p.water.wave = x => wave(x, t, 6.2, 590, 7, 2.4) + wave(x, t, 7.35, 600, 11, 3, 300) + BUBBLES.reduce((s, b) => s + wave(x, t, b.t + SWELL + HOLD, b.x, 3, 1.3, 170), 0);
      const base = Capy.local(p); p.map = (q, w) => base(turned(q, k, w ?? Capy.headness(q)), w);
      const look = (x, w) => { const q = base([x, 331.85], 1); return dash(q[0], q[1], w, 13.5 * lid); };
      p.eyePath = () => look(mix(606.3, 542, k), mix(78.6, 40, k));
      Capy.draw($, p, night);
      const in2 = smooth(.35, 1, k); $('eye2').setAttribute('d', look(mix(716, 638, in2), 40 * in2 + .01)); $('eye2').setAttribute('opacity', in2 > 0 ? 1 : 0);
      const nose = x => { const q = base([x, 402], 1); return dash(q[0], q[1], 13, 9); }, in3 = smooth(.6, 1, k); $('nose').setAttribute('d', nose(mix(650, 575, k)) + nose(mix(676, 605, k))); $('nose').setAttribute('opacity', (.5 * in3).toFixed(3));
      const e = base([mix(668, 697, k), mix(314, 296, k)], 1); $('far').setAttribute('cx', e[0].toFixed(2)); $('far').setAttribute('cy', e[1].toFixed(2));
      if (night) for (let i = 5; i < 10; i++) { const g = $('barat' + i), s = 1 - smooth(.25, .95, down); g.setAttribute('transform', g.getAttribute('transform').replace(/scale\(.*$/, `scale(${s.toFixed(4)} ${s.toFixed(4)})`)); }
      BUBBLES.forEach((b, i) => { const s = t - b.t, up = track(s, [[0, 0], [SWELL, 1, 'sine']]), pop = track(s, [[SWELL + HOLD, 0], [SWELL + HOLD + POP, 1, 'in2']]), r = b.r / 10;
        $('bub' + i).setAttribute('transform', `translate(${b.x} ${((night ? 621 : 607) + p.water.wave(b.x)).toFixed(2)}) scale(${(up % 1 || (up && pop < 1) ? r * (.6 + .4 * up + .3 * pop) : 0).toFixed(3)} ${(r * up * (1 - pop)).toFixed(3)})`); });
    } };
})();
