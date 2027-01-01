// The year: it drifts down a river from stop to stop. At each one there is something on the bank; the words are the page's.
// `stops`, 3 to 7; `wide` (1640 x 560) for a screen, otherwise 800 x 560 for a phone. Phases, in order: rest1, go1, rest2, go2 ... restN.
// A rest is a loop of 4 s; a go takes it to the next stop (6 s, the last one 8 s) and must be played whole. Any rest can begin as soon as the go before it ends.
import { Capy, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix, clamp } = K, { C, N, bez, LAMPX, PARTS } = Capy, soft = bez(.37, 0, .63, 1), drift = bez(.38, 0, .46, 1);
  const SIZE = .62, WATER = 520, BANK = 356, NEXT = 1150, SIDE = 318, REST = 4, GO = 6, LAST = 8; // the animal's size, the two levels, how far the next stop is, how far the object is from the animal
  const r = (x, y, w, h, rx, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${f}"/>`, p = (d, f) => `<path d="${d}" fill="${f}"/>`, o = (x, y, a, f, b = a) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}"/>`, l = (d, s, w) => `<path d="${d}" stroke="${s}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  // Colours: day, night, and the lit side at night (the lantern floats to the left of the object).
  const DAY = { red: '#c94f3d', blue: '#46609a', sand: '#d9a94e', page: '#ead9ab', stone: '#8d8a80', cut: '#6f6c64', wood: '#7c4b28', leaf: '#5d9a62', orange: '#ef8e32', lamp: '#f2bf4a', bank: '#9fb58a', tuft: '#7fa173' };
  const NIGHT = { red: '#6a2c3a', blue: '#4c62a0', sand: '#7a6242', page: '#b98f5c', stone: '#1a2444', cut: '#121a34', wood: '#3a2531', leaf: '#173a45', orange: '#c06a24', lamp: N.lamp, bank: '#14203f', tuft: '#101a36' };
  // Each stands on 0, 0. lit: only at night.
  const THINGS = {
    stone: (c, lit) => [[0, -24, 70, 27], [-6, -68, 52, 21], [5, -103, 38, 17], [-2, -130, 23, 13]].map(([x, y, a, b], i) => o(x, y, a, i % 2 ? c.cut : c.stone, b) + (lit ? p(`M${x - a * .35} ${y - b * .94}A${a} ${b} 0 0 0 ${x - a * .35} ${y + b * .94}A${a * 1.1} ${b * 1.2} 0 0 1 ${x - a * .35} ${y - b * .94}Z`, N.warm) : '')).join(''),
    books: (c, lit) => [[-76, -34, 152, c.blue], [-62, -66, 132, c.sand], [-70, -98, 126, c.red]].map(([x, y, w, f]) => r(x, y, w, 34, 7, f) + r(x + w - 30, y + 7, 30, 20, 2, c.page) + (lit ? r(x, y, 13, 34, 6, N.warm) : '')).join('') + `<g transform="translate(6 -98) rotate(-9)">${p('M0 0Q-26-18-62-8V-50Q-26-60 0-40Q26-60 62-50V-8Q26-18 0 0Z', c.page) + l('M0-38V-4', c.sand, 5)}</g>`,
    lantern: (c, lit) => (lit ? o(22, -128, 74, '#2f4a7c') : '') + l('M-22 2V-172Q-22-186-8-186H22V-170', c.wood, 11) + r(2, -168, 40, 9, 3, c.wood) + p('M2-158C-12-144-12-114 2-100H42C56-114 56-144 42-158Z', c.lamp) + l('M-6-140Q22-133 50-140M-6-118Q22-111 50-118', lit ? N.warm : '#e2a234', 5) + r(4, -101, 36, 9, 3, c.wood),
    tree: (c, lit) => l('M0 4V-96M0-52L30-84', c.wood, 17) + p('M-92-128C-96-164-66-186-42-178C-28-208 30-210 44-180C78-186 102-154 90-124C84-94 50-84 26-92C4-78-34-80-48-92C-72-90-90-104-92-128Z', c.leaf) + (lit ? p('M-92-128C-96-164-66-186-42-178C-62-168-74-150-70-128C-68-110-60-98-48-92C-72-90-90-104-92-128Z', '#7f7a4a') : '') + [[-46, -128], [2, -160], [14, -112], [56, -140]].map(([x, y]) => o(x, y, 13, c.orange)).join(''),
    bridge: (c, lit) => p('M-150 6C-150-10-142-26-122-42C-82-74-42-86 0-86S82-74 122-42C142-26 150-10 150 6H104C92-28 48-48 0-48S-92-28-104 6Z', c.wood) + [-110, -56, 0, 56, 110].map(x => { const y = -84 + 42 * (x / 118) ** 2; return l(`M${x} ${y}V${y - 42}`, c.wood, 9); }).join('') + l('M-128-72C-84-112-40-126 0-126S84-112 128-72', c.wood, 10) + (lit ? l('M-128-72C-106-92-84-105-62-113', N.warm, 5) + p('M-150 6C-150-10-142-26-122-42C-128-24-124-8-122 6Z', N.warm) : ''),
  };
  const ORDER = ['stone', 'books', 'tree', 'lantern', 'stone', 'books'], reeds = (x, c) => `<g transform="translate(${x} ${BANK + 4})">${l('M-16 0Q-19-22-25-34M0 0Q0-26 2-46M16 0Q20-18 29-28', c.tuft, 8)}</g>`, bush = (x, c) => `<g transform="translate(${x} ${BANK + 4})">${p('M-62 2C-64-26-38-36-24-28C-12-50 24-48 30-24C48-28 62-16 60 2Z', c.tuft)}</g>`;
  const lens = (a, h) => `M${-a} 0C${-a * .6} ${-h * 1.25} ${a * .5} ${-h * 1.35} ${a} 0C${a * .6} ${h * 1.35} ${-a * .5} ${h * 1.25} ${-a} 0Z`, GLINTS = [[52, 8, 1], [72, 9], [48, 8], [38, 8], [22, 6], [40, 7], [140, 10, 2], [128, 10, 2], [84, 9, 2], [44, 7, 2]];

  const make = (/** @type {{ stops: number, wide: boolean }} */ { stops, wide }) => {
    const n = clamp(Math.round(stops), 3, 7), W = wide ? 1640 : 800, CX = wide ? 660 : 268, things = [...ORDER.slice(0, n - 1), 'bridge'], /** @type {Record<string, number[]>} */ phases = {}, legs = []; let D = 0;
    for (let i = 0; i < n; i++) { phases['rest' + (i + 1)] = [D, D + REST]; legs.push({ i, a: D, b: D + REST, go: false }); D += REST; if (i < n - 1) { const g = i === n - 2 ? LAST : GO; phases['go' + (i + 1)] = [D, D + g]; legs.push({ i, a: D, b: D + g, go: true, last: i === n - 2 }); D += g; } }
    const long = (n - 1) * NEXT + W, put = (x, s) => `<g transform="translate(${x} ${BANK})">${s}</g>`;
    // River bars that stay in their place, so that the passing is seen; near ones pass faster.
    const bars = (row, gap, from, h, f, k) => { let s = ''; for (let x = -200, j = 0; x < long * k + 300; j++) { const w = from * (.55 + .45 * Math.abs(Math.sin(j * 2.3 + row))); s += r(x.toFixed(0), row - h / 2, w.toFixed(0), h, h / 2, f); x += w + gap * (.6 + .8 * Math.abs(Math.sin(j * 1.7 + row * 2))); } return s; };
    return { duration: D, phases, viewBox: `0 80 ${W} 560`,
      markup: (u, night) => { const c = night ? NIGHT : DAY, water = night ? '#21386a' : C.water;
        const bank = Array.from({ length: n }, (_, i) => put(CX + SIDE + i * NEXT, THINGS[things[i]](c, night)) + (i < n - 1 ? reeds(CX + SIDE + (i + .44) * NEXT, c) + bush(CX + SIDE + (i + .62) * NEXT, c) : '')).join('');
        const land = night ? r(-300, BANK, long + 900, 24, 0, c.bank) : Array.from({ length: n + 1 }, (_, i) => r(CX + SIDE - 180 + (i - 1) * NEXT - 380, BANK, 500, 13, 6.5, c.bank) + r(CX + SIDE - 180 + (i - 1) * NEXT + 140, BANK, 480, 13, 6.5, c.bank) + r(CX + SIDE - 180 + (i - 1) * NEXT + 640, BANK, 110, 13, 6.5, c.bank)).join('');
        const inlet = things.map((m, i) => m === 'bridge' ? night ? r(CX + SIDE + i * NEXT - 104, BANK, 208, 26, 0, N.water) : r(CX + SIDE + i * NEXT - 84, BANK, 168, 13, 6.5, water) : '').join(''); // the water the bridge crosses
        const place = `translate(${CX} ${WATER}) scale(${SIZE}) translate(-527 -621)`, body = f => `<g id="${u}-float"><path id="${u}-body" fill="${f}"/>${night ? `<clipPath id="${u}-skin"><path id="${u}-skinline"/></clipPath><g clip-path="url(#${u}-skin)"><path id="${u}-light" fill="${N.warm}"/></g>` : ''}<path id="${u}-eye" fill="${night ? N.eye : C.eye}"/></g>`;
        const far = `<g id="${u}-far" ${night ? '' : 'opacity=".34"'}>${bars(408, 190, 150, 9, water, 1)}${bars(446, 260, 190, 11, water, 1)}</g>`, near = `<g id="${u}-near" ${night ? '' : 'opacity=".5"'}>${bars(620, 230, 240, 15, water, 1.25)}</g>`;
        if (!night) return `<g id="${u}-bank">${bank}${land}${inlet}</g>${far}<g transform="${place}"><clipPath id="${u}-cut"><path id="${u}-cutline"/></clipPath><g clip-path="url(#${u}-cut)">${body(C.body)}</g><g fill="${C.water}">${PARTS.map(q => `<path id="${u}-${q}"/>`).join('')}</g></g>${near}`;
        return `<clipPath id="${u}-tile"><rect x="0" y="80" width="${W}" height="560" rx="60"/></clipPath><g clip-path="url(#${u}-tile)"><rect x="0" y="80" width="${W}" height="560" fill="${N.sky}"/><g id="${u}-stars">${Array.from({ length: wide ? 16 : 8 }, (_, i) => o(((i * 373 + 90) % W), 108 + (i * 71) % 130, 2 + (i % 3) * .8, '#9fb2d8')).join('')}</g><g id="${u}-bank">${bank}${land}${inlet}</g><rect x="0" y="${BANK + 14}" width="${W}" height="400" fill="${N.water}"/>${far}<g transform="${place}"><ellipse cx="${LAMPX}" cy="575" rx="190" ry="120" fill="#223c6e"/>${[0, 1, 2].map(i => `<circle id="${u}-fly${i}" r="5" fill="${N.lamp}"/>`).join('')}${body(N.dark)}<path id="${u}-sea" fill="${N.water}"/><path d="M678 620C678 668 763 692 850 692S1022 668 1022 620Z" fill="#223c6e"/>${GLINTS.map(([a, h, k], i) => `<g id="${u}-barat${i}"><path id="${u}-bar${i}" fill="${k === 1 ? N.lamp : k ? N.dark : N.warm}" d="${lens(a, h)}"/></g>`).join('')}<g id="${u}-lampat"><g id="${u}-lamp">${p('M827 520C799 536 799 592 827 608H873C901 592 901 536 873 520Z', N.lamp) + p('M809 544C833 551 867 551 891 544L893 551C867 558 833 558 807 551ZM807 577C833 584 867 584 893 577L891 584C867 591 833 591 809 584Z', N.warm) + p('M824 510H876A4 4 0 0 1 880 514V523H820V514A4 4 0 0 1 824 510ZM805 604H895L887 628H813Z', N.wood)}</g></g></g>${near}</g>`; },
      rig: ($, night) => t => {
        const g = legs.find(q => t < q.b) || legs[legs.length - 1], s = t - g.a, L = g.b - g.a, end = g.i === n - 1, k = g.go ? s / L : 0;
        const q = Capy.idle(s, g.go ? { bob: L / 2, ripple: L, blinks: [L - 1] } : { bob: 4, ripple: 4, blinks: end ? [] : [2.3] }), h = q.head, W0 = q.water.parts;
        const way = g.go ? T(s, [[.35, 0], [L - .1, 1, drift]]) : 0, cam = (g.i + way) * NEXT, pace = g.go ? smooth(.3, L * .3, s) * smooth(L - .3, L * .5, s) : 0;
        if (g.go) { // it looks where it goes, leans back as the river takes it, watches the next thing come and turns to it
          h.rot = T(s, [[0, 0], [.8, -4, soft], [L * .35, -2, soft], [L * .62, -3.5, soft], [L * .85, 2, soft], [L, 0, soft]]); h.y = T(s, [[0, 0], [.8, -5, soft], [L * .6, -3, soft], [L * .85, 4, soft], [L, 0, soft]]);
          q.x = T(s, [[.2, 0], [1.5, -16, soft], [L * .5, -6, soft], [L * .78, 12, soft], [L, 0, soft]]); q.eye.x = T(s, [[0, 0], [.5, 11, soft], [L * .8, 11], [L - .2, 0, soft]]); q.eye.y = T(s, [[0, 0], [.5, -4, soft], [L * .8, -4], [L - .2, 0, soft]]);
          q.ear.rot = T(s, [[0, 0], [.9, -5, soft], [L * .6, -4, soft], [L * .9, 0, soft]]); W0['ripple-1'].left = -46 * pace; W0['ripple-2'].left = -74 * pace; W0['dash-1'].left = -50 * pace;
          q.water.wave = x => pace * 5 * Math.exp(-(((x - 668) / 70) ** 2)) * -1 + pace * 2.5 * Math.sin(x / 52 + s * 3.2);
        }
        if (end || g.last) { const e = end ? 1 : smooth(L - 1.6, L, s); q.eye.lid = mix(q.eye.lid, .3, e); q.y += 9 * e; h.rot += 2.5 * e; h.y += 6 * e; if (end) q.breath = 5 * (1 - Math.cos(2 * Math.PI * s / 4)) / 2; } // the last rest: eyes half shut, lower in the water
        Capy.draw($, q, night);
        $('bank').setAttribute('transform', `translate(${(-cam).toFixed(2)} 0)`); $('far').setAttribute('transform', `translate(${(-cam).toFixed(2)} 0)`); $('near').setAttribute('transform', `translate(${(-cam * 1.25).toFixed(2)} 0)`); if (night) $('stars').setAttribute('transform', `translate(${(-cam * .006).toFixed(2)} 0)`);
      } };
  };
  return Object.assign(make({ stops: 5, wide: true }), { of: make });
})();
