// It minds the files that could not be sent: a small raft tied to it, still, with one sheet for each, 0 (empty) to 4.
import { Capy } from "../rig";

export default (() => {
  const { N, C } = Capy, DAY = { log: '#8a5c2f', log2: '#77491f', end: '#b98457', rope: '#7c4b28', paper: '#f0dcae', fold: '#cfb27a', line: '#a8894f', box: '#c89a5b' }, NIGHT = { log: '#22335f', log2: '#1b2950', end: '#3a5088', rope: '#0e1530', box: '#2c4074', paper: '#5b76a8', fold: '#7f97c2', line: '#3a5386' };
  const sheet = (x, y, a, c) => `<g transform="translate(${x} ${y}) rotate(${a})"><path fill="${c.paper}" d="M-25 0V-70Q-25-76-19-76H9L25-60V0Z"/><path fill="${c.fold}" d="M9-76V-65Q9-60 14-60H25Z"/><path d="M-13-46H12" stroke="${c.line}" stroke-width="6" stroke-linecap="round"/></g>`;
  const PLACE = [[], [[118, 0]], [[92, -7], [142, 6]], [[78, -11], [117, -1], [156, 9]], [[70, -14], [102, -5], [134, 4], [166, 13]]];
  // three logs side by side, tied, and the sheets in an open box on them; the rope goes round the animal, behind it
  const raft = (n, night) => { const c = night ? NIGHT : DAY, y = 564; const logs = [2, 1, 0].map(i => { const x = -6 + 13 * i, Y = y + 20 - 14 * i; return `<rect x="${x}" y="${Y}" width="216" height="30" rx="15" fill="${i % 2 ? c.log2 : c.log}"/><circle cx="${x + 201}" cy="${Y + 15}" r="9.5" fill="${c.end}"/>`; }).join('') + `<path d="M30 ${y + 52}L54 ${y - 8}M160 ${y + 52}L184 ${y - 8}" stroke="${c.rope}" stroke-width="7"/>`;
    return `<path d="M222 ${y + 8}Q268 ${y + 34} 340 ${y - 16}" fill="none" stroke="${c.rope}" stroke-width="7" stroke-linecap="round"/>${logs}${PLACE[n].map(([x, a]) => sheet(x, y + 6, a, c)).join('')}${n ? `<path fill="${c.box}" d="M40 ${y - 32}H188L182 ${y + 14}H46Z"/><path d="M94 ${y - 13}H134" stroke="${c.log}" stroke-width="8" stroke-linecap="round"/>` : ''}`; };
  const X = -40, W = 968;
  const make = (/** @type {number} */ files) => ({ duration: 0, viewBox: `${X} 200 ${W} 585`,
    markup: (u, night) => { const r = raft(Math.min(4, files), night);
      if (night) { const m = Capy.markup(u, {}, true).replaceAll('x="128" y="130" width="800" height="655"', `x="${X}" y="200" width="${W}" height="585"`), k = m.indexOf(`<g id="${u}-float"`); return m.slice(0, k) + r + m.slice(k); }
      return r + Capy.markup(u, {}, false) + `<rect x="-14" y="605" width="206" height="32" rx="16" fill="${C.water}"/><rect x="40" y="659" width="196" height="31" rx="15.5" fill="${C.water}"/>`; },
    rig: ($, night) => () => { const p = Capy.idle(0, { bob: 4, ripple: 4, blinks: [] }); p.eye.x = -15; p.eye.y = 3; Capy.draw($, p, night); if (night) $('sea').setAttribute('d', $('sea').getAttribute('d').replace('L0 800Z', 'L-80 621L-80 800Z')); } });
  return Object.assign(make(1), { of: make });
})();
