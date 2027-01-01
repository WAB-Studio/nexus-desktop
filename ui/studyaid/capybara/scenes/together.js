// One to six capybaras floating in the same river, each with room for an avatar over its head. 20 s, seamless, calm.
// Seats are fixed, so nobody moves when somebody comes or goes. `seats`, six at most: what is over each head, a `picture` or
// its `initials` (empty, nothing is over it), or null for an empty one; `arriving`: the seats of those who come up now.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const { smooth, mix, track } = K, { C, N, lean } = Capy, D = 20, TUCK = 0, LINE = 372, FACE = 42, W = 1760, H = 500;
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
  // from the middle out: [x, size, side it looks to, height of the bob, when its bob starts, its blinks, when its ear moves]
  const SEATS = [[780, .56, 1, 11, 0, [3.1, 13.4], 8.2], [1065, .52, -1, 9, 1.7, [6.3, 17], 15.1], [508, .5, 1, 10, 3.1, [1.4, 10.6], 17.6], [1318, .55, -1, 11, .9, [8.8, 15.5], 4.6], [244, .54, 1, 10, 2.3, [5.2, 12], 11.3], [1552, .49, -1, 9, 3.6, [2.3, 14.3], 9.7]];
  // the river under the surface: [x, depth, width, how much it fades, when]
  const river = [[200, 31, 170, .4, .1], [470, 31, 320, .3, .5], [822, 31, 300, .35, .2], [1140, 31, 280, .3, .6], [1490, 31, 330, .4, .35], [360, 62, 180, .5, .3], [690, 62, 240, .45, .6], [970, 62, 120, .5, .15], [1270, 62, 230, .5, .45]];
  // as much of the river as the seats that are taken need
  const view = seats => { const last = seats.findLastIndex(Boolean); return last < 2 ? [535, 40, 800, 430] : last < 4 ? [320, 40, 1200, 460] : [0, 0, W, H]; };
  const plain = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), three = ['A', 'B', 'C'].map(initials => ({ initials }));
  const face = (id, { picture, initials }, night) => picture ? `<clipPath id="${id}"><circle r="${FACE}"/></clipPath><image href="${plain(picture)}" x="${-FACE}" y="${-FACE}" width="${2 * FACE}" height="${2 * FACE}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>` : `<text y="12" text-anchor="middle" font-size="34" font-weight="600" fill="${night ? N.eye : C.water}">${plain(initials)}</text>`;
  const make = (/** @type {{ seats: ({ picture?: string | null, initials: string } | null)[], arriving?: number[] }} */ { seats, arriving = [] }) => { const box = view(seats), [X0, Y0, BW, BH] = box; return { duration: D, phases: { float: [0, D] }, viewBox: box.join(' '),
    markup: (u, night) => { const each = SEATS.map((_, i) => `<g id="${u}-one${i}">${palMarkup(u, 'p' + i, night, night ? N.dark : C.body)}</g>`).join(''), faces = SEATS.map((_, i) => `<g id="${u}-face${i}">${seats[i]?.picture || seats[i]?.initials ? `<circle r="${FACE}" fill="${night ? N.halo : C.water}" opacity="${night ? 1 : .22}"/>${face(`${u}-round${i}`, seats[i], night)}` : ''}</g>`).join('');
      const bars = river.map(([, , w], i) => `<rect id="${u}-bar${i}" x="${-w / 2}" y="-10" width="${w}" height="20" rx="10" fill="${night ? N.dark : C.water}"/>`).join('');
      return night ? `<clipPath id="${u}-tile"><rect x="${X0}" y="${Y0}" width="${BW}" height="${BH}" rx="${.07 * Math.min(BW, 1000)}"/></clipPath><g clip-path="url(#${u}-tile)"><rect width="${W}" height="${H}" fill="${N.sky}"/>${[[90, 70], [585, 48], [850, 96], [1200, 52], [1680, 84]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="${N.lamp}"/>`).join('')}${each}<path id="${u}-top" fill="${N.water}"/>${bars}${faces}</g>`
        : `<clipPath id="${u}-cut"><path id="${u}-cutline"/></clipPath><g clip-path="url(#${u}-cut)">${each}</g><path id="${u}-top" fill="none" stroke="${C.water}" stroke-width="21" stroke-linecap="round" stroke-linejoin="round"/>${bars}${faces}`; },
    rig: ($, night) => { let last, come = 0; return t => {
      come = Math.min(1, come + (((t - (last ?? t)) % D + D) % D) / 2.6); last = t; // the easing is done below
      const here = SEATS.map((_, i) => !seats[i] ? 0 : arriving.includes(i) ? come : 1);
      // the surface swells a little round whoever is coming or going
      const wave = x => SEATS.reduce((a, [X], i) => { const k = here[i], d = (x - X) / 190; return k > 0 && k < 1 ? a - 9 * Math.sin(Math.PI * k) ** 2 * Math.cos(2 * Math.PI * (Math.abs(d) * .8 - k * 1.5)) * Math.exp(-d * d) : a; }, 0);
      const line = (a, b) => { let d = ''; for (let x = a; x <= b; x += 20) d += `L${x} ${(LINE + wave(x)).toFixed(2)}`; return d; };
      if (night) $('top').setAttribute('d', `M-20 ${H + 20}${line(-20, W + 20)}L${W + 20} ${H + 20}Z`); else { $('top').setAttribute('d', 'M' + line(40, W - 40).slice(1)); $('cutline').setAttribute('d', `M0 -50${line(0, W)}L${W} -50Z`); }
      river.forEach(([x, y, w, br, at], i) => { const r = lean(t, 5, .25 + at * .6); $('bar' + i).setAttribute('transform', `translate(${x} ${LINE + y}) scale(${(1 - .07 * r).toFixed(4)} 1)`); $('bar' + i).setAttribute('opacity', (night ? 1 : 1 - br * r).toFixed(3)); });
      SEATS.forEach(([x, s, side, bob, off, blinks, ear], i) => { const k = here[i], up = (1 - Math.cos(Math.PI * k)) / 2, b = bob * (.5 - .5 * Math.cos(2 * Math.PI * (t + off) / 4)), y = LINE - 165 * s - b + (1 - up) * 410 * s;
        const e = track(t, [[ear, 0], [ear + .15, -12, 'sine'], [ear + .32, 4, 'sine'], [ear + .55, 0, 'sine']]), shut = Math.max(...blinks.map(z => track(t, [[z, 0], [z + .18, 1, 'sine'], [z + .5, 0, 'sine']])));
        $('one' + i).setAttribute('opacity', k > 0 ? 1 : 0); palDraw($, 'p' + i, night, { x: 0, y: 0 }, { x, y, s, side, rot: -4 * Math.sin(Math.PI * k), ear: e, lid: 1 - .9 * shut });
        const show = smooth(.62, 1, k), fx = x + side * (606 - 615) * s; $('face' + i).setAttribute('transform', `translate(${fx.toFixed(2)} ${(y + (280.6 - 461) * s - FACE - 22 + 16 * (1 - show)).toFixed(2)}) scale(${(.8 + .2 * show).toFixed(3)})`); $('face' + i).setAttribute('opacity', show.toFixed(3)); });
    }; } }; };
  return Object.assign(make({ seats: three }), { of: make });
})();
