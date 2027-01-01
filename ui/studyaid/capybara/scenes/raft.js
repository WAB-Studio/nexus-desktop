// It floats beside a small raft tied to it, with a box of sheets on it.
import { Capy } from "../rig";

export default (() => {
  const { N, C } = Capy, DAY = { log: '#8a5c2f', log2: '#77491f', end: '#b98457', rope: '#7c4b28', paper: '#f0dcae', fold: '#cfb27a', line: '#a8894f', box: '#c89a5b' }, NIGHT = { log: '#22335f', log2: '#1b2950', end: '#3a5088', rope: '#0e1530', box: '#2c4074', paper: '#5b76a8', fold: '#7f97c2', line: '#3a5386' };
  const sheet = (x, y, a, c) => `<g transform="translate(${x} ${y}) rotate(${a})"><path fill="${c.paper}" d="M-25 0V-70Q-25-76-19-76H9L25-60V0Z"/><path fill="${c.fold}" d="M9-76V-65Q9-60 14-60H25Z"/><path d="M-13-46H12" stroke="${c.line}" stroke-width="6" stroke-linecap="round"/></g>`;
  const Y = 564, VIEW = '-40 -8 968 793'; // wider than the others' and as tall for its width
  // three logs side by side, tied, and the sheets in an open box on them; the rope goes round the animal, behind it
  const raft = c => { const logs = [2, 1, 0].map(i => { const x = -6 + 13 * i, y = Y + 20 - 14 * i; return `<rect x="${x}" y="${y}" width="216" height="30" rx="15" fill="${i % 2 ? c.log2 : c.log}"/><circle cx="${x + 201}" cy="${y + 15}" r="9.5" fill="${c.end}"/>`; }).join('') + `<path d="M30 ${Y + 52}L54 ${Y - 8}M160 ${Y + 52}L184 ${Y - 8}" stroke="${c.rope}" stroke-width="7"/>`;
    return `<path d="M222 ${Y + 8}Q268 ${Y + 34} 340 ${Y - 16}" fill="none" stroke="${c.rope}" stroke-width="7" stroke-linecap="round"/>${logs}${[[78, -11], [117, -1], [156, 9]].map(([x, a]) => sheet(x, Y + 6, a, c)).join('')}<path fill="${c.box}" d="M40 ${Y - 32}H188L182 ${Y + 14}H46Z"/><path d="M94 ${Y - 13}H134" stroke="${c.log}" stroke-width="8" stroke-linecap="round"/>`; };
  return { duration: 8, viewBox: VIEW, phases: { float: [0, 8] },
    markup: (u, night) => { const r = `<g id="${u}-raft">${raft(night ? NIGHT : DAY)}</g>`, [x, y, w, h] = VIEW.split(' ');
      if (night) return Capy.markup(u, {}, true).replaceAll('x="128" y="130" width="800" height="655"', `x="${x}" y="${y}" width="${w}" height="${h}"`).replace(`<g id="${u}-float"`, `${r}$&`);
      return r + Capy.markup(u, {}, false) + `<rect x="-14" y="605" width="206" height="32" rx="16" fill="${C.water}"/><rect x="40" y="659" width="196" height="31" rx="15.5" fill="${C.water}"/>`; },
    rig: ($, night) => t => { const p = Capy.idle(t, { ripple: 4 }); p.eye.x = -15; p.eye.y = 3; Capy.draw($, p, night);
      $('raft').setAttribute('transform', `rotate(${(.8 * Math.sin(Math.PI * t / 2)).toFixed(3)} 100 ${Y}) translate(0 ${(4 * Capy.swing(t + 1, 4)).toFixed(2)})`);
      if (night) $('sea').setAttribute('d', $('sea').getAttribute('d').replace('L0 800Z', 'L-80 621L-80 800Z')); } };
})();
