// The course has arrived: its stones fall into the water one after another, two rows that grow towards us, and there is a path. The stones stay: `rest` can repeat. `of(n)`: 2 to 8 stones, 6 to 9 s to fall.
import { Capy, K } from "../rig";

export default (() => {
  const T = K.track, { bez, N, C } = Capy, soft = bez(.37, 0, .63, 1), G = 4000;
  // two pebbles, 100 wide, the waterline at 0
  const STONE = ['M-50 -3C-50 -23 -41 -36 -27 -40C-10 -45 14 -45 29 -41C43 -36 50 -22 50 -3C50 9 42 15 28 15H-28C-42 15 -50 9 -50 -3Z', 'M-50 -2C-51 -18 -44 -30 -29 -36C-11 -42 18 -48 34 -39C46 -31 50 -17 50 -2C50 9 42 15 28 15H-28C-42 15 -50 9 -50 -2Z'];
  const LIT = 'M33 20C41 4 42 -18 27 -50H64V20Z', NEAR = 742, FAR = 676;
  const SIZES = { 1: [1.3, 1.72], 2: [1.22, 1.6], 3: [1.08, 1.34], 4: [.94, 1.12] };
  // the far row from the animal's chest back, the near one the other way
  const lay = n => { const far = Math.ceil(n / 2), near = n - far, a = SIZES[far][0], b = SIZES[Math.max(near, far)][1], row = (m, k, mid, gap) => Array.from({ length: m }, (_, i) => mid + (i - (m - 1) / 2) * (100 * k + gap));
    return [...row(far, a, [0, 640, 590, 520, 506][far], [0, 0, 104, 92, 44][far]).reverse().map(x => ({ x, y: FAR, k: a, row: 0 })), ...row(near, b, [0, [0, 450, 590][far], far === 2 ? 477 : 520, far === 3 ? 420 : 506, 437][near], far === 2 ? 66 : far === 3 ? 66 : 26).map(x => ({ x, y: NEAR, k: b, row: 1 }))]; };
  const make = n => {
    const D = 6 + (n - 2) * .5, FIRST = 1.3, LAST = D - 2.3, step = (LAST - FIRST) / (n - 1), stones = lay(n).map((s, i) => ({ ...s, i, t: FIRST + step * i })), DROP = 640, FALL = Math.sqrt(2 * DROP / G);
    // u: time since it touched the water. It goes in, and the water gives it back a little.
    const height = u => u < 0 ? G * (u + FALL) ** 2 / 2 - DROP : T(u, [[0, 0], [.09, 11, 'out2'], [.46, -3, soft], [.85, 0, soft]]);
    const part = u => T(u, [[-.02, 0], [.14, 1.32, 'out2'], [.55, .94, soft], [.95, 1, soft]]); // the bars give way, come back and stay parted
    const ring = (t, t0, amp, x0) => x => { const r = Math.hypot(x - x0, 50) - 50, s = t - t0 - r / 380; return s <= 0 ? 0 : amp * Math.exp(-r / 210) * K.smooth(0, .2, s) * Math.exp(-2.4 * s) * Math.sin(2 * Math.PI * 1.05 * s); };
    const ROWS = [{ y: 674.7, bars: [[266, 758]], from: 'ripple-2' }, { y: 728.4, bars: [[339, 562], [586, 696]], from: 'dash-1' }];
    const reach = ROWS.map((r, j) => { const s = stones.filter(q => q.row === j), a = Math.min(...s.map(q => q.x - 50 * q.k)) - 92, b = Math.max(...s.map(q => q.x + 50 * q.k)) + 92; return [Math.min(0, Math.max(146, a) - r.bars[0][0]), Math.max(0, b - r.bars[r.bars.length - 1][1])]; });
    const drops = stones.flatMap(s => [[-1, 1, 14], [1, .8, 12], [.5, 1.25, 9]].map(([side, up, r]) => ({ s, x: s.x + side * (side > 0 && s.x > 660 ? 30 : 42) * s.k, vx: side * (side > 0 && s.x > 660 ? 10 : 95), vy: -520 * up, r: r * (.7 + .25 * s.k) })));
    return { duration: 1.5 * D, stones: n, phases: { build: [0, D], rest: [D, 1.5 * D] },
      markup: (u, night) => { const W = night ? '#6f8fc4' : C.water;
        const one = ({ i, y, row }) => `${night ? `<clipPath id="${u}-dry${i}"><rect x="100" y="-900" width="860" height="${y + 904}"/></clipPath><clipPath id="${u}-in${i}"><path d="${STONE[i % 2]}"/></clipPath><g clip-path="url(#${u}-dry${i})">` : ''}<g id="${u}-stone${i}"><path fill="${(night ? ['#426199', '#5375b0'] : ['#84817a', '#9b988d'])[row]}" d="${STONE[i % 2]}"/>${night ? `<path fill="${N.warm}" clip-path="url(#${u}-in${i})" d="${LIT}"/>` : ''}</g>${night ? `</g><path id="${u}-foot${i}" fill="#0f1c3a" d="M-62 1C-38 -3 38 -3 62 1C38 9 -38 9 -62 1Z"/>` : ''}`;
        const row = j => (night ? '' : `<path id="${u}-row${j}" fill="none" stroke="${C.water}" stroke-width="31.6" stroke-linecap="round" stroke-linejoin="round"/>`) + stones.filter(s => s.row === j).map(one).join('');
        return Capy.markup(u, { top: row(0) + row(1) + drops.map((_, i) => `<circle id="${u}-drop${i}" fill="${W}"/>`).join('') }, night); },
      rig: ($, night) => t => {
        const p = Capy.idle(t, { bob: D / 2, ripple: D / 2, blinks: [D - .8, D + 1.7] }), h = p.head, W = p.water.parts, much = K.clamp(step / 1.3, .55, 1);
        // the eyes go up to meet each stone and come down with it; the head after them, less
        const gaze = lag => T(t, [[.35 + lag, 0], ...stones.flatMap(s => [[s.t - Math.min(.42, step * .5) + lag, -1, soft], [s.t + .1 + lag, 1, bez(.5, 0, .5, 1)]]), [LAST + .6 + lag, 1], [LAST + 1.2 + lag, 0, soft]]), eye = gaze(0), head = gaze(.1) * much;
        p.eye.y = eye < 0 ? 11 * eye : 9 * eye; p.eye.x = 5 * Math.abs(eye); h.rot = head < 0 ? 4 * head : 7 * head; h.y = head < 0 ? 3 * head : 9 * head;
        const calm = K.smooth(D, D - .8, t), waves = stones.map(s => ring(t, s.t, (s.row ? 9 : 12), s.x)), wave = x => waves.reduce((a, f) => a + f(x), 0) * calm; p.water.wave = wave;
        p.y += stones.reduce((a, s) => a + T(t - s.t, [[.1, 0], [.35, 5 * much, soft], [1.1, 0, soft]]), 0); // the water it displaced reaches the animal
        const far = W['ripple-2'], near = W['dash-1']; if (!night) for (const q of ['ripple-2', 'dash-1', 'dash-2']) W[q] = { ...W[q], opacity: 0 };
        Capy.draw($, p, night);
        if (!night) ROWS.forEach((r, j) => { const own = stones.filter(s => s.row === j), w = T(t, [[own[0]?.t - .1 || 0, 0], [(own[0]?.t || 0) + .6, 1, soft]]), c = j ? near : far; let segs = r.bars.map(([a, b]) => [a + 15.8, b - 15.8]); segs[0][0] += reach[j][0] * w; segs[segs.length - 1][1] += reach[j][1] * w;
          if (j && own.length) { const k = T(t, [[own[0].t - .1, 0], [own[0].t + .5, 1, soft]]); segs[0][1] += 12 * k; segs[1][0] -= 12 * k; } // the two halves of the last row meet
          for (const s of own) { const o = part(t - s.t); if (o <= 0) continue; const g = (50 * s.k + 28) * o, a = s.x - g, b = s.x + g; segs = segs.flatMap(([l, m]) => b <= l || a >= m ? [[l, m]] : [[l, a], [b, m]].filter(([x, y]) => y - x > 6)); }
          const low = j ? 11.6 * w : 0; // it comes nearer with its stones
          $('row' + j).setAttribute('opacity', K.mix(c.opacity, 1, w).toFixed(3)); $('row' + j).setAttribute('d', segs.map(([a, b]) => { const m = Math.max(1, Math.round((b - a) / 30)); return Array.from({ length: m + 1 }, (_, i) => { const x = a + (b - a) * i / m; return `${i ? 'L' : 'M'}${x.toFixed(1)} ${(r.y + low + wave(x) * (j ? .3 : .55)).toFixed(2)}`; }).join(''); }).join('')); });
        stones.forEach(s => { const u = Math.max(t - s.t, -FALL), y = s.y + height(u), tilt = T(u, [[-FALL, s.i % 2 ? 16 : -16], [0, s.i % 2 ? 5 : -5, 'lin'], [.5, 0, soft]]); $('stone' + s.i).setAttribute('transform', `translate(${s.x.toFixed(1)} ${y.toFixed(2)}) rotate(${tilt.toFixed(2)}) scale(${s.k.toFixed(3)})`); $('stone' + s.i).setAttribute('opacity', t - s.t > -FALL ? 1 : 0);
          if (night) { const o = part(t - s.t); $('foot' + s.i).setAttribute('transform', `translate(${s.x.toFixed(1)} ${s.y + 5}) scale(${(s.k * o).toFixed(3)} ${(s.k * Math.min(1, o)).toFixed(3)})`); } });
        drops.forEach((d, i) => { const u = t - d.s.t - .03, y = d.vy * u + 1700 * u * u / 2, on = u > 0 && y < 6; $('drop' + i).setAttribute('cx', (d.x + d.vx * u * (on ? 1 : 0)).toFixed(1)); $('drop' + i).setAttribute('cy', (d.s.y + (on ? y : 0)).toFixed(1)); $('drop' + i).setAttribute('r', on ? (d.r * K.smooth(0, .07, u)).toFixed(2) : 0); });
      } };
  };
  return Object.assign(make(5), { of: make });
})();
