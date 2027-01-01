// The week's oranges, still: one floats for each exercise done, 0 to 10; with the week met it has one on its head.
import { Capy } from "../rig";

export default (() => {
  const { N, C } = Capy, R = 27, SIZE = [.78, .89, 1]; // smaller the farther up
  // where each comes in: x, row of the water
  const SPOTS = [[690, 0], [430, 1], [236, 0], [655, 2], [290, 1], [505, 2], [729, 1], [360, 2], [580, 1], [766, 0]], TOP = [605, 659, 712], LEAF = 'M2-22C2-37-10-45-28-42C-26-28-15-19 2-22Z', LIT = 'M4-26.7A27 27 0 0 1 9 25.5C14 17 17-9 4-26.7Z';
  const fruit = (x, y, turn, night, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><circle r="${R}" fill="${night ? '#a9581f' : '#ee8a2a'}"/>${night ? `<path d="${LIT}" fill="#f6a544"/>` : ''}<path transform="rotate(${turn})" d="${LEAF}" fill="${night ? '#3c7a62' : '#5d9a62'}"/></g>`;
  const turn = i => [8, -6, 14, -10, 4, 18, -4, 10, -12, 6][i];
  const put = o => SPOTS.slice(0, Math.max(0, Math.min(10, o.n ?? 0))).map(([x, row], i) => ({ x, row, i }));
  const draw = ($, night) => { const p = Capy.idle(0, { bob: 4, ripple: 4, blinks: [] }); Capy.draw($, p, night); };
  const make = (/** @type {{ n: number, met: boolean }} */ o) => ({ duration: 0,
    markup: (u, night) => {
      const list = put(o), head = o.met ? fruit(648, 280.6 - R + 1.5, 4, night) : '';
      // night: each floats on the sea, cut by its own line, with a dark mirror below
      if (night) return Capy.markup(u, { back: head, top: list.sort((a, b) => a.row - b.row).map(({ x, row, i }) => { const y = [628, 672, 722][row]; return `<clipPath id="${u}-f${i}"><rect x="${x - 50}" y="${y - 90}" width="100" height="90"/></clipPath><ellipse cx="${x}" cy="${y + 1}" rx="${(R + 9) * SIZE[row]}" ry="6" fill="${N.dark}"/><g clip-path="url(#${u}-f${i})">${fruit(x, y - 14 * SIZE[row], turn(i), true, SIZE[row])}</g>`; }).join('') }, true);
      const m = Capy.markup(u, { back: head }, false), rows = k => list.filter(f => f.row === k).map(f => fruit(f.x, TOP[k] - 14 * SIZE[k], turn(f.i), false, SIZE[k])).join(''), bar = n => `<path id="${u}-${n}"/>`;
      // each row of oranges is behind its own bar of water
      const at = m.indexOf(`<g id="${u}-water"`), w = `fill="${C.water}"`;
      return m.slice(0, at) + `${rows(0)}<g id="${u}-water" ${w}>${bar('ripple-1')}${bar('dash-3')}</g>${rows(1)}<g ${w}>${bar('ripple-2')}</g>${rows(2)}<g ${w}>${bar('dash-1')}${bar('dash-2')}</g>`;
    },
    rig: ($, night) => () => draw($, night) });
  return Object.assign(make({ n: 7, met: false }), { of: make });
})();
