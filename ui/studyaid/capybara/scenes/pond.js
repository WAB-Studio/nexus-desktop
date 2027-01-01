// The student's own pond, for the top of their page: the capybara of grow.js with its bank, and one lily pad on the water for each topic mastered.
// It takes `tracks`: each one's `color` and its `topics`' ids in the order they were mastered; `fresh`: the ids of the new ones, which open once; `courses` finished, for the age and the things on the bank (without them it is grown, and has none); `grew`: the last one is new; `narrow`, for a phone. It is drawn over the light of the hour (`daylight`).
// How the pads gather: each track has its own place on the water and its pads go out from it, always to the nearest free spot, so those already there stay; farther is smaller; the more there are, the smaller all are. Every pad that is not new is in one path for each track and tone: 200 topics are about 20 elements.
import { Capy, K } from "../rig";
import grow from "./grow";

export default (() => {
  const { track, smooth, mix, clamp } = K, { io, N, C } = Capy, TAU = 2 * Math.PI, D = 3.2, BACK = 664, GOLD = 2.39996;
  const SAMPLE = { tracks: [['#0e7490', 19], ['#4d7c0f', 12], ['#b7791f', 8], ['#be185d', 5]].map(([color, n], k) => ({ color, topics: Array.from({ length: n }, (_, i) => `${k}-${i}`) })), fresh: ['1-11'], courses: 4 };
  const WIDE = { x: -1010, w: 2420, bottom: 905, top: 238 }, NARROW = { x: -668, w: 1596, bottom: 1010, top: 238 }, box = o => o.narrow ? NARROW : WIDE;
  const blend = (a, b, k) => `color-mix(in srgb, ${b} ${Math.round(k * 100)}%, ${a})`;
  const f = v => v.toFixed(1), FLAT = .33;
  const near = (y, b) => mix(.62, 1.3, (y - BACK) / (b.bottom - BACK)); // how much bigger it is there
  const layout = o => {
    const b = box(o), T = o.tracks.filter(t => t.topics.length), total = T.reduce((n, t) => n + t.topics.length, 0), r0 = (total <= 12 ? 52 : total <= 40 ? 42 : total <= 90 ? 34 : total <= 150 ? 29 : 25.5) * (o.narrow ? 1.14 : 1), taken = [], pads = [];
    // the places, by number of tracks: spread over the width, one nearer and the next farther
    const anchor = T.map((_, i) => [b.x + b.w * (i + .5) / T.length, mix(BACK, b.bottom, [.7, .32, .6, .42][i % 4])]);
    const free = (x, y, r) => x - r > b.x + 24 && x + r < b.x + b.w - 24 && y - r * FLAT > BACK - 12 && y + r * FLAT < b.bottom - 16 && ((x - 500) / 345) ** 2 + ((y - 680) / 92) ** 2 > 1 && Math.hypot((x - 850) / 105, (y - 690) / 82) > 1 && !(o.courses && x - r < 220 && x + r > -680 && y - r * FLAT < 700) && taken.every(p => Math.hypot(x - p.x, (y - p.y) / FLAT) > (r + p.r) * (total > 60 ? .97 : 1.05));
    const next = T.map(() => 0);
    for (let i = 0, left = total; left > 0; i++) T.forEach((t, k) => { if (i >= t.topics.length) return; left--;
      for (let n = next[k]; n < 2600; n++) { const q = r0 * .62 * Math.sqrt(n), a = n * GOLD + k, y = anchor[k][1] + q * Math.sin(a) * FLAT * 1.15, r = r0 * near(y, b) * (.84 + .16 * Math.sin(n * 2.3 + k)), x = anchor[k][0] + q * Math.cos(a) * 1.25; if (!free(x, y, r)) continue;
        const p = { x, y, r, k, id: t.topics[i], notch: 200 + 140 * ((n * .618 + k * .37) % 1), tone: i % 3 === 1 ? 1 : 0 }; taken.push(p); pads.push(p); next[k] = Math.max(0, n - 40); break; } });
    return { b, T, pads };
  };
  // A pad lying on the water, open by `k` (0 folded, 1 open), with its cut towards `notch`
  const pad = ({ x, y, r, notch }, k = 1, size = 1) => { const half = mix(168, 13, k), R = r * size, P = d => { const a = d * Math.PI / 180; return `${f(x + R * Math.cos(a))} ${f(y + R * FLAT * Math.sin(a))}`; }; return `M${f(x - R * .12 * Math.cos(notch * Math.PI / 180))} ${f(y - R * .12 * FLAT * Math.sin(notch * Math.PI / 180))}L${P(notch + half)}A${f(R)} ${f(R * FLAT)} 0 ${half < 90 ? 1 : 0} 1 ${P(notch - half)}Z`; };
  const colors = (t, night, many) => night ? [blend(t.color, '#1d3a66', .58), blend(t.color, '#1d3a66', .42), blend(t.color, '#dfe6f2', .45)] : [blend(t.color, '#a9d2ab', many ? .55 : .42), blend(t.color, '#b9dcb6', many ? .6 : .5), blend(t.color, '#fff6f0', .62)];
  const flower = ({ x, y, r }, c, heart) => { const s = r / 34; return `<g transform="translate(${f(x)} ${f(y - 1)}) scale(${f(s * 10) / 10})"><path fill="${c}" d="M0 3C-17 3-24-6-25-13C-16-13-11-10-9-7C-11-15-6-22 0-27C6-22 11-15 9-7C11-10 16-13 25-13C24-6 17 3 0 3Z"/><path fill="${heart}" d="M0 3C-7 0-8-8 0-15C8-8 7 0 0 3Z"/></g>`; };
  const plan = o => { const L = layout(o), set = new Set(o.fresh || []), fresh = L.pads.filter(p => set.has(p.id)).slice(0, 6), old = L.pads.filter(p => !fresh.includes(p)); return { ...L, fresh, old }; };
  const make = (/** @type {{ tracks: { color: string, topics: string[] }[], fresh?: string[], courses?: number, grew?: boolean, narrow?: boolean }} */ o) => { const age = grow.ageFor(o.courses ?? Infinity), things = Math.min(8, o.courses ?? 0), grows = o.grew && age > grow.ageFor(o.courses - 1);
    const { b, T, old, fresh, pads } = plan(o), h = b.bottom - b.top; return { duration: D, viewBox: `${b.x} ${b.top} ${b.w} ${h}`,
    markup: (u, night) => {
      const rect = `x="${b.x}" y="${b.top}" width="${b.w}" height="${h}"`, shade = night ? '#12203f' : blend('transparent', C.water, .16);
      let still = `<path fill="${shade}" transform="translate(0 5)" d="${old.map(p => pad(p)).join('')}"/>`, flowers = '';
      T.forEach((t, k) => { const c = colors(t, night, pads.length > 60), mine = old.filter(p => p.k === k); for (const tone of [0, 1]) { const d = mine.filter(p => p.tone === tone).map(p => pad(p)).join(''); if (d) still += `<path fill="${c[tone]}" d="${d}"/>`; }
        pads.filter(p => p.k === k).forEach((p, i) => { if (i % (pads.length > 60 ? 24 : 12) === 4 && old.includes(p)) flowers += flower(p, c[2], night ? blend(c[2], '#1d3a66', .35) : blend(t.color, '#fff3ec', .3)); }); });
      const news = `<g id="${u}-rings" fill="none" stroke="${night ? '#5b7fb8' : '#8fb5a0'}" stroke-width="5">${fresh.map((_, i) => `<ellipse id="${u}-ring${i}a"/><ellipse id="${u}-ring${i}b"/>`).join('')}</g>` + fresh.map((p, i) => `<path id="${u}-newshade${i}" fill="${shade}" transform="translate(0 5)"/><path id="${u}-new${i}" fill="${colors(T[p.k], night, pads.length > 60)[p.tone]}"/><path id="${u}-newlit${i}" fill="${night ? blend(T[p.k].color, '#dfe6f2', .25) : T[p.k].color}"/>`).join('');
      const pond = `<g id="${u}-pads">${still}${flowers}${news}</g>`, scene = grow.markup(u, night, { things });
      if (night) return scene.replace(/x="-668" y="130" width="1596" height="655"/g, rect).replace('rx="96"', 'rx="72"').replace(new RegExp(`(<path id="${u}-sea"[^>]*/>)`), `$1${pond}`);
      return pond + scene;
    },
    rig: ($, night) => {
      const X = fresh.length ? fresh.reduce((s, p) => s + p.x, 0) / fresh.length : 0, lead = fresh[0], REACH = 1.45;
      return t => {
        const { g, p } = grow.poseAt(t, { age, grow: grows }); // the calm, and the growing when asked
        if (lead) {
          const side = clamp((X - 560) / 500, -1, 1), eye = track(t, [[REACH, 0], [REACH + .28, 1, io], [2.5, 1], [D, 0, io]]), head = track(t, [[REACH + .1, 0], [REACH + .65, 1, io], [2.45, 1], [D, 0, io]]);
          p.eye.x += 17 * side * eye; p.eye.y += 11 * eye; p.eye.lid *= 1 - .1 * eye; p.head.rot += (side > 0 ? 7 : 4.5) * head; p.head.y += 14 * head; p.head.x += 7 * side * head;
          const from = X < 480 ? 210 : 760, base = p.water.wave; p.water.wave = x => { const s = t - REACH + .15 - Math.abs(x - from) / 620; return base(x) + (s <= 0 ? 0 : 5 * Math.sin(TAU * s / .8) * Math.exp(-2.2 * s) * smooth(0, .2, s) * smooth(D, D - .4, t)); };
        }
        grow.write($, g, p, night, t);
        if (night) $('sea').setAttribute('d', $('sea').getAttribute('d').replace('M1100 800', `M${b.x + b.w + 20} ${b.bottom + 20}L${b.x + b.w + 20} 621`).replace('L0 800Z', `L${b.x - 20} 621L${b.x - 20} ${b.bottom + 20}Z`));
        // it comes up folded, opens like a fan, and the ring it makes goes out to the animal
        fresh.forEach((q, i) => { const s = t - .14 * i, k = track(s, [[.25, 0], [1.25, 1, io]]), size = track(s, [[.1, 0], [.6, .9, 'out2'], [1.25, 1.55, io], [1.6, 1.5], [2.5, 1, io]]), d = size > 0 ? pad(q, k, size) : ''; $('new' + i).setAttribute('d', d); $('newshade' + i).setAttribute('d', d); $('newlit' + i).setAttribute('d', d); $('newlit' + i).setAttribute('opacity', smooth(2.7, 1.7, s).toFixed(3));
          for (const [n, t0] of [['a', .5], ['b', .95]]) { const c = (s - t0) / 1.5, e = $('ring' + i + n), R = q.r + (i ? 80 : 200) * (1 - (1 - clamp(c)) ** 1.6); e.setAttribute('cx', f(q.x)); e.setAttribute('cy', f(q.y)); e.setAttribute('rx', f(R)); e.setAttribute('ry', f(R * FLAT)); e.setAttribute('opacity', c <= 0 || c >= 1 ? 0 : (.9 * smooth(0, .12, c) * (1 - c)).toFixed(3)); } });
      };
    } }; };
  return Object.assign(make(SAMPLE), { of: make });
})();
