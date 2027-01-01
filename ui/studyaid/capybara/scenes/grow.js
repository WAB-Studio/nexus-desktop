// The pond's animal (pond.js), which grows with the courses: a pup, a young one, a nearly grown one and the app's own drawing; and behind it a bank where each finished course leaves one thing, up to eight. All still but for the calm bob, and the change from one age to the next, once.
// `ageFor(courses)` gives the age, 0 to 3; `poseAt(t, { age, grow })`, `grow` to come from the age before.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io, N, C } = Capy, GROW = 3.2, TAU = 2 * Math.PI;
  // ear: centre and size (1 = the adult's); X: front of the snout; rt, rj: how round it is above and at the jaw; rump, chest: the ends of the trunk; nape: where back and head meet; hump: the back's middle; eye: centre, half width, half height
  const AGES = [
    { ear: [469, 467], k: .74, brow: 516, top: 455, X: 607, rt: 49, rj: 44, jaw: 568, throat: 13, rump: 384, chest: 548, hump: [413, 556], nape: [455, 534], eye: [541, 497, 22, 6], bars: [112, -104], size: .5 },
    { ear: [484, 403], k: .86, brow: 548, top: 387, X: 680, rt: 52, rj: 50, jaw: 531, throat: 20, rump: 350, chest: 592, hump: [392, 525], nape: [458, 486], eye: [573, 434, 29, 5.8], bars: [70, -62], size: .7 },
    { ear: [495, 352], k: .94, brow: 572, top: 331, X: 724, rt: 51, rj: 50, jaw: 493, throat: 26, rump: 320, chest: 626, hump: [375, 495], nape: [464, 446], eye: [592, 379, 35, 5.5], bars: [32, -28], size: .86 },
    { ear: [503, 309], k: 1, brow: 590, top: 280.6, X: 757.2, rt: 50.3, rj: 49.6, jaw: 461, throat: 30, rump: 298, chest: 650, hump: [361.6, 473.2], nape: [468.7, 416.4], eye: [606.3, 331.85, 39, 5.3], bars: [0, 0], size: 1 }];
  const HEAD = ['ear', 'k', 'brow', 'top', 'X', 'rt', 'rj', 'jaw', 'eye'];
  const between = (i, trunk, head = trunk) => { const a = AGES[i], b = AGES[Math.min(3, i + 1)]; return Object.fromEntries(Object.keys(a).map(n => [n, mix(a[n], b[n], HEAD.includes(n) ? head : trunk)])); };
  const f = (...v) => v.map(x => (+x).toFixed(1)).join(' ');
  const outline = g => { const e = (x, y) => [g.ear[0] + g.k * (x - 503), g.ear[1] + g.k * (y - 309)], M = e(527, 298), b = .557, [hx, hy] = g.hump, [nx, ny] = g.nape, w = nx - hx, h = hy - ny, q = e(495.5, 335.5);
    return `M${f(...M)}C${f(mix(M[0], g.brow, .29), mix(M[1], g.top, .69), mix(M[0], g.brow, .6), g.top, g.brow, g.top)}L${f(g.X - g.rt, g.top)}C${f(g.X - g.rt * (1 - b), g.top, g.X, g.top + g.rt * .445, g.X, g.top + g.rt)}L${f(g.X, g.jaw - g.rj)}C${f(g.X, g.jaw - g.rj * .42, g.X - g.rj * .41, g.jaw, g.X - g.rj, g.jaw)}L${f(g.chest + g.throat, g.jaw)}C${f(g.chest + g.throat * .433, g.jaw, g.chest, g.jaw + g.throat * .433, g.chest, g.jaw + g.throat)}L${f(g.chest, 690)}L${f(g.rump, 690)}L${f(g.rump, 608)}C${f(g.rump, mix(608, hy, .31), mix(g.rump, hx, .35), mix(608, hy, .76), hx, hy)}C${f(hx + .265 * w, hy - .39 * h, hx + .64 * w, hy - .85 * h, nx, ny)}C${f(nx + .03 * (q[0] - nx), mix(ny, q[1], .39), mix(nx, q[0], .42), mix(ny, q[1], .76), ...q)}C${f(...e(473, 330), ...e(467, 304), ...e(482.4, 289))}C${f(...e(494.2, 277.2), ...e(514.6, 279.3), ...e(523.9, 293.1))}Z`; };
  const light = g => { const s = (g.jaw - g.top) / 180.4, X = g.X, j = g.jaw, c = g.chest, y = g.top + 41 * s; return `M${f(X + 43, y)}L${f(X, y)}C${f(X - 15 * s, y + 22 * s, X - 19 * s, y + 50 * s, X - 23 * s, j - 63 * s)}C${f(X - 29 * s, j - 37 * s, X - 53 * s, j - 25 * s, c + 22 * s, j - 17 * s)}C${f(c + 6 * s, j - 13 * s, c - 5 * s, j + s, c - 7 * s, j + 25 * s)}C${f(c - 9 * s, mix(j, 614, .5), c - 28 * s, mix(j, 614, .76), c - 62 * s, 614)}C${f(c - 80 * s, 634, c - 90 * s, 650, c - 94 * s, 700)}L${f(c + 70, 700)}L${f(c + 70, j + 39 * s)}L${f(X + 43, j + 19 * s)}Z`; };
  const bar = ([x, y, a, b], lid) => { const h = Math.max(.8, b * lid), r = Math.min(h, a); return `M${f(x - a + r, y - h)}L${f(x + a - r, y - h)}A${f(r, r)} 0 0 1 ${f(x + a - r, y + h)}L${f(x - a + r, y + h)}A${f(r, r)} 0 0 1 ${f(x - a + r, y - h)}Z`; };

  // ---- the bank and its things. Each stands on y = 0; the night has the same shapes as shadows of two tones.
  const TONE = { day: { wood: '#7c4b28', wood2: '#9a6a3e', red: '#c9573f', yel: '#e6ad45', cream: '#f0e2c2', green: '#5d9a62', green2: '#2f6e50', blue: '#4d6a9c', orange: '#ee8a2a', sand: '#dcc79c', lamp: '#f0c25a', grass: '#5d9a62' }, night: { wood: '#0e1530', wood2: '#1f2e59', red: '#25376a', yel: '#31477e', cream: '#3c548c', green: '#16234a', green2: '#111b38', blue: '#1b2a54', orange: '#a9581f', sand: '#16244a', lamp: N.lamp, grass: '#111b38' } };
  const R = (x, y, w, h, c, r = 4) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`, P = (d, c) => `<path d="${d}" fill="${c}"/>`, L = (d, c, w) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`, O = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const THINGS = [
    [236, c => R(-44, -20, 88, 20, c.blue) + R(-36, -38, 74, 18, c.red) + R(-40, -56, 68, 18, c.yel) + R(20, -20, 8, 20, c.cream, 0) + R(-26, -38, 7, 18, c.cream, 0)],
    [158, c => L('M0 0V-156Q0-170 14-170H24', c.wood, 9) + P('M8-150H40L45-112Q24-102 3-112Z', c.lamp) + R(6, -158, 36, 9, c.wood, 4) + R(8, -112, 32, 8, c.wood, 4)],
    [14, c => P('M-9 0C-5-40-8-70-14-96H16C9-70 8-40 12 0Z', c.wood) + P('M0-206C34-208 52-186 52-166C72-154 72-118 46-106C30-92 2-92-6-98C-34-88-66-104-62-134C-70-160-48-180-34-180C-28-196-14-206 0-206Z', c.green) + O(-32, -128, 10, c.orange) + O(8, -160, 10, c.orange) + O(34, -130, 10, c.orange)],
    [-136, c => L('M-78 0L-70-112M78 0L70-112', c.wood, 10) + P('M-70-104C-48-34 48-34 70-104C50-66-50-66-70-104Z', c.red) + P('M-36-64C-14-46 14-46 36-64L30-56C12-40-12-40-30-56Z', c.cream)],
    [-282, c => L('M0-72L-26 0M0-72L26 0M0-72V-4', c.wood, 7) + `<g transform="rotate(-28 0 -78)">${R(-46, -90, 62, 22, c.blue, 6)}${R(12, -94, 34, 30, c.yel, 6)}${R(-60, -86, 18, 14, c.wood, 4)}</g>`],
    [-402, c => L('M0 0L14-150', c.wood2, 8) + `<g transform="rotate(5 14 -150)">${P('M-76-96C-70-152-26-176 14-176S98-152 104-96Z', c.red)}${P('M-24-96C-20-140-4-168 14-176C32-168 48-140 52-96Z', c.cream)}</g>` + R(-52, -14, 62, 14, c.yel, 7)],
    [-552, c => P('M-74-26H74C66 8 50 28 28 32H-30C-52 28-66 8-74-26Z', c.wood2) + R(-78, -32, 156, 11, c.wood, 5) + R(-36, -42, 72, 11, c.yel, 5), 1],
    [98, c => '<g transform="scale(.84)">' + L('M-16 8Q-18-50-26-92M4 8Q4-60 4-122M20 8Q24-44 34-80', c.green2, 7) + R(-33, -116, 13, 34, c.wood, 6) + R(-2, -150, 13, 38, c.wood, 6) + R(29, -104, 12, 32, c.wood, 6) + '</g>']];
  const LEFT = [330, 168, 112, -72, -236, -342, -470, -470, -470], BANK = 590;
  const island = (u, n, night) => { if (!n) return ''; const c = TONE[night ? 'night' : 'day'], w = night ? N.water : C.water, l = LEFT[n], far = n > 6 ? -650 : l - 40;
    const bank = `<path fill="${c.sand}" d="M${l - (night ? 18 : 10)} ${night ? 624 : 608}C${l - 4} ${night ? 606 : 600} ${l + 10} ${BANK - 1} ${l + 52} ${BANK - 2}H270C316 ${BANK - 2} ${night ? '338 602 350 624' : '332 597 340 608'}Z"/>`;
    const water = night ? '' : `<g fill="${w}"><rect x="${far}" y="605" width="${190 - far}" height="32" rx="16"/><rect x="${far + 50}" y="659" width="${Math.max(60, 190 - far - 20)}" height="31" rx="15.5"/></g>`;
    return THINGS.slice(0, n).map(([x, draw, afloat], i) => afloat || i === 7 ? '' : `<g id="${u}-thing${i}" transform="translate(${x} ${BANK + 2})">${draw(c)}</g>`).join('') + bank + THINGS.slice(0, n).map(([x, draw, afloat], i) => afloat || i === 7 ? `<g id="${u}-thing${i}" transform="translate(${x} ${BANK + 2})">${draw(c)}</g>` : '').join('') + water + (night && n > 1 ? `<g fill="${N.lamp}" opacity=".75"><rect x="160" y="640" width="48" height="8" rx="4"/><rect x="152" y="662" width="62" height="8" rx="4"/><rect x="168" y="684" width="34" height="7" rx="3.5"/></g>` : ''); };

  const view = '-668 130 1596 655';
  const write = ($, g, p, night, t) => {
    const z = g.size, [nx, ny] = g.nape, pivot = [nx + 121 * z, ny + 54 * z], h = p.head, at = (q, w = smooth(.2, .8, ((q[0] - nx) * 100 - (q[1] - ny - 84 * z) * 150) / (32500 * z))) => { const r = K.rot(q, pivot, h.rot * w); return [r[0] + h.x * z * w, r[1] + h.y * z * w]; };
    p.outline = () => K.warp(K.parse(outline(g), 2), q => at(q)); p.eyePath = () => K.warp(K.parse(bar([g.eye[0] + p.eye.x * z, g.eye[1] + p.eye.y * z, g.eye[2], g.eye[3]], p.eye.lid)), q => at(q, 1));
    const W = p.water.parts, [a, b] = g.bars; W['ripple-1'].left = a; W['ripple-1'].right = b; W['ripple-2'].left = a * .9; W['ripple-2'].right = b * .9; W['dash-1'].left = a * .6; W['dash-1'].right = b * .55; W['dash-2'].left = b * .45; W['dash-2'].right = b * .75; W['dash-3'].x = b;
    Capy.draw($, p, night);
    if (night) { $('light').setAttribute('d', K.str(K.warp(K.parse(light(g), 2), q => at(q)))); const mid = (g.rump + g.chest) / 2, k = (g.chest - g.rump) / 352; for (let i = 5; i < 10; i++) { const e = $('barat' + i), m = e.getAttribute('transform').match(/translate\((\S+) (\S+)\)/); e.setAttribute('transform', `translate(${(i === 5 ? g.chest - 20 : mid + (+m[1] - 474) * k).toFixed(1)} ${m[2]}) scale(${k.toFixed(3)} 1)`); } }
  };
  // one change: it breathes in and settles low, then the trunk fills, the head follows, and the water opens round it
  const change = s => ({ trunk: track(s, [[.75, 0], [1.75, 1.05, io], [2.3, 1, io]]), head: track(s, [[.95, 0], [2, 1.04, io], [2.6, 1, io]]), y: track(s, [[0, 0], [.75, 9, io], [1.7, -6, io], [2.7, 0, io]]), lid: track(s, [[.35, 1], [.8, .14, io], [1.9, .14], [2.35, 1, io]]) });
  return { AGES, GROW, poseAt, write, ageFor: n => n < 1 ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3,
    markup: (u, night, { things }) => { const m = Capy.markup(u, {}, night), isle = island(u, things, night);
      if (!night) return isle + m;
      // the night's tile is as wide as the scene, and the bank goes behind the animal and over the sky
      const [x, y, w, h] = view.split(' '), wide = m.replaceAll('x="128" y="130" width="800" height="655"', `x="${x}" y="${y}" width="${w}" height="${h}"`), k = wide.indexOf(`<g id="${u}-float">`), glow = things > 1 ? `<circle cx="184" cy="460" r="92" fill="${N.halo}"/>` : '', cut = isle.lastIndexOf('<g fill="#ffd27a"');
      const [land, mirror] = cut > 0 && things > 1 ? [isle.slice(0, cut), isle.slice(cut)] : [isle, '']; return (wide.slice(0, k) + glow + land + wide.slice(k)).replace(/<\/g>$/, mirror + '</g>'); } };
  function poseAt(t, o) {
      const i = o.grow ? Math.max(0, o.age - 1) : o.age, s = o.grow ? t : 0;
      const q = change(Math.min(s, GROW)), g = between(i, i > 2 ? 0 : q.trunk, i > 2 ? 0 : q.head), p = Capy.idle(t, { bob: 4, ripple: 4, blinkEvery: 9 });
      p.y *= g.size; if (i < 3) { p.y += q.y * g.size; p.eye.lid *= q.lid; }
      const wave = (x, u) => u <= 0 ? 0 : 6 * Math.sin(TAU * u / 1.05) * Math.exp(-1.9 * u) * smooth(0, .25, u); p.water.wave = x => i < 3 && s > 0 ? wave(x, s - 1 - Math.abs(x - 470) / 380) * smooth(GROW, GROW - .5, s) : 0;
      return { g, p };
  }
})();
