// The light of this hour behind a scene, in the light theme (the dark one has its night): dawn, noon, dusk, and an evening with
// fireflies. Not a scene: `markup` goes around one, and `paint` after it is drawn.
import { Capy, K } from "../rig";

const { track, smooth, mix, clamp } = K, { io, LINE } = Capy, TAU = 2 * Math.PI;
// band: the water under the line; bars: what moves on it; glow: the disc behind the sun
const LOOK = {
  dawn: { sky: '#f8e3d3', band: '#efd3c1', sun: '#f0a688', glow: '#fbeee2', body: '#a5703e', bars: '#47725f', eye: '#fbf1e6' },
  noon: { sky: '#e3efeb', band: '#cfe3dc', sun: '#f5d27e', glow: '#f0f6f0', body: '#a8743f', bars: '#1f5c45', eye: '#f4f0e8' },
  dusk: { sky: '#f3c4a0', band: '#e3a988', sun: '#dc6a44', glow: '#f8d5b6', body: '#96602f', bars: '#5d4a48', eye: '#fbe6cf' },
  evening: { sky: '#7f8ab3', band: '#68749f', sun: '#e9a184', glow: '#8f98bf', body: '#704b31', bars: '#2c3a61', eye: '#f6e4c4' },
};
const HOURS = [[0, 'evening'], [5, 'evening'], [6.5, 'dawn'], [8, 'dawn'], [10, 'noon'], [16, 'noon'], [18, 'dusk'], [19.3, 'dusk'], [20.8, 'evening'], [24, 'evening']];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const look = h => { let i = 0; while (i < HOURS.length - 2 && h > HOURS[i + 1][0]) i++; const [a, A] = HOURS[i], [b, B] = HOURS[i + 1], k = io(clamp((h - a) / (b - a))); return Object.fromEntries(Object.keys(LOOK.noon).map(n => [n, hex(mix(rgb(LOOK[A][n]), rgb(LOOK[B][n]), k))])); };
const FLIES = [[262, 330, 0, 6.6], [424, 236, 3, 5.6], [214, 486, 6, 6], [806, 404, 9, 6.6], [772, 540, 12, 5.4]];

/** `box`: the scene's viewBox; `radius`, of its corners. */
export const markup = (u, scene, box, radius) => { const [x, y, w, h] = box.split(' ').map(Number), all = `x="${x}" y="${y}" width="${w}" height="${h}"`; return `<clipPath id="${u}-day-tile"><rect ${all} rx="${radius}"/></clipPath><g id="${u}-day-all" clip-path="url(#${u}-day-tile)"><rect id="${u}-day-sky" ${all}/><circle id="${u}-day-halo"/><circle id="${u}-day-sun"/><rect id="${u}-day-band" x="${x}" y="${LINE}" width="${w}" height="${y + h - LINE}"/><g id="${u}-day-mirror">${[[50, 646, 8], [66, 672, 9], [44, 698, 8], [28, 722, 7]].map(([w, y, h]) => `<rect x="${-w}" y="${y}" width="${2 * w}" height="${h}" rx="${h / 2}"/>`).join('')}</g>${FLIES.map((_, i) => `<circle id="${u}-day-fly${i}" fill="#fdeebc"/>`).join('')}${scene}</g>`; };

/** `t`, in seconds, for the fireflies. */
export const paint = (part, t) => {
  const $ = n => part('day-' + n), now = new Date(), h = now.getHours() + now.getMinutes() / 60, c = look(h), fill = (n, v) => $(n).setAttribute('fill', v);
  fill('sky', c.sky); fill('band', c.band); fill('sun', c.sun); fill('halo', c.glow); fill('mirror', c.sun);
  // what is drawn in the theme's colours takes the hour's
  for (const [n, v] of [['capybara', c.body], ['bg', c.eye], ['accent', c.bars]]) $('all').style.setProperty('--color-' + n, v);
  // it comes up behind the back, stays over it, and is next seen setting in front: never behind the head
  const late = h > 16.6, x = late ? track(h, [[17, 806], [19.8, 848, 'lin']]) : track(h, [[5.6, 196], [9, 262, 'sine'], [12, 352, 'sine'], [16.4, 384, 'sine']]), y = late ? track(h, [[17, 470], [19.8, 690, 'sine']]) : track(h, [[5.6, 668], [9, 372, 'sine'], [12, 236, 'sine'], [16.4, 262, 'sine']]);
  const low = smooth(330, 560, y), up = late ? smooth(17.1, 17.6, h) * smooth(19.9, 19.3, h) : smooth(5.8, 6.4, h) * smooth(16.3, 15.9, h);
  for (const [n, r] of [['sun', mix(44, 58, low)], ['halo', mix(82, 120, low)]]) { $(n).setAttribute('cx', x.toFixed(1)); $(n).setAttribute('cy', y.toFixed(1)); $(n).setAttribute('r', r.toFixed(1)); $(n).setAttribute('opacity', up.toFixed(3)); }
  $('mirror').setAttribute('transform', `translate(${x.toFixed(1)} 0)`); $('mirror').setAttribute('opacity', (low * up * .85).toFixed(3));
  const dark = Math.max(smooth(20, 21.2, h), smooth(5.2, 4.4, h));
  FLIES.forEach(([X, Y, d, r], i) => { const b = TAU * (t / 20 + d / 20), e = $('fly' + i); e.setAttribute('cx', (X + 20 * Math.sin(b)).toFixed(1)); e.setAttribute('cy', (Y + 11 * Math.sin(2 * b)).toFixed(1)); e.setAttribute('r', (r * (.72 + .28 * Math.cos(2 * b + d))).toFixed(2)); e.setAttribute('opacity', dark.toFixed(3)); });
};
