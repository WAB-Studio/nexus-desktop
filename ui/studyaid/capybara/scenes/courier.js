// The red bird brings an envelope, lets it go and leaves. Once, 3 s, for a place of 48 px; at the end only the envelope is there, where the page's own may take over. Redrawn for that size: fewer and thicker shapes. Give the svg `overflow: visible`, so that it comes and goes without an edge.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth } = K, { io } = Capy, D = 3, DROP = 1.42, FLOOR = 45, G = 190, TAU = 2 * Math.PI;
  const DAY = { body: '#d4623f', wing: '#a3432a', far: '#e7a283', eye: '#fdf6ea', paper: '#e6c682', fold: '#8a5c2f' }, NIGHT = { body: '#e0724d', wing: '#b04c30', far: '#8f4a36', eye: '#fdf3e0', paper: '#f0d9a6', fold: '#8a5c2f' };
  // one curve through timed points
  const way = keys => t => { const n = keys.length; t = Math.min(Math.max(t, keys[0][0]), keys[n - 1][0]); let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++; const [a, b] = [keys[i], keys[i + 1]], p = keys[i - 1] ?? a, q = keys[i + 2] ?? b, h = b[0] - a[0], k = (t - a[0]) / h;
    return [1, 2].map(j => { const m0 = (b[j] - p[j]) / (b[0] - p[0] || h) * h, m1 = (q[j] - a[j]) / (q[0] - a[0] || h) * h, k2 = k * k, k3 = k2 * k; return (2 * k3 - 3 * k2 + 1) * a[j] + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * b[j] + (k3 - k2) * m1; }); };
  const fly = way([[0, -24, 11], [.45, -9, 16], [.85, 5.5, 20.5], [1.15, 11, 20], [DROP, 12.8, 19.2], [DROP + .22, 13.4, 16.4], [DROP + .6, 15.5, 17], [DROP + .9, 24, 13], [DROP + 1.2, 38, 4], [DROP + 1.5, 56, -9]]);
  const closed = pts => { const n = pts.length, P = i => pts[(i + n) % n]; let d = 'M' + P(0).map(v => v.toFixed(2)).join(' '); for (let i = 0; i < n; i++) { const [a, b, c, e] = [P(i - 1), P(i), P(i + 1), P(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(v => v.toFixed(2)).join(' '); } return d + 'Z'; };
  const wing = (a, tip, L, w) => { const u = r => [Math.cos(r * Math.PI / 180), -Math.sin(r * Math.PI / 180)], U = u(a), V = u(tip), q = [U[0] * L * .5, U[1] * L * .5], e = [q[0] + V[0] * L * .55, q[1] + V[1] * L * .55], o = (p, d, k) => [p[0] - d[1] * k, p[1] + d[0] * k]; return closed([[-U[0] * w * .8, -U[1] * w * .8], o([0, 0], U, w), o(q, U, w * .95), e, o(q, V, -w * .9), o([0, 0], U, -w)]); };
  const beat = t => { const big = track(t, [[0, 34], [.5, 30], [1, 44, io], [DROP + .6, 42], [DROP + .95, 50, io], [2.9, 46]]), mid = track(t, [[0, 158], [.9, 160], [1.1, 140, io], [DROP + .6, 142], [DROP + .9, 164, io]]); return mid - big * Math.sin(TAU * 4 * (t - .1)); };
  const tilt = t => track(t, [[0, 6], [.6, 2, io], [1.05, -16, io], [DROP, -12, io], [DROP + .6, -6, io], [DROP + 1, -20, io]]);
  return { duration: D, viewBox: '0 0 48 48', phases: { bring: [0, DROP], leave: [DROP, D] },
    markup: (u, night) => { const c = night ? NIGHT : DAY; return `<g id="${u}-bird"><path id="${u}-far" transform="translate(1 -3.4)" fill="${c.far}"/><path d="M0 7.2A7 7 0 0 0 1-6.8C-3-6.6-6-5.6-8.6-4L-15.2-4.4C-17.2-4.2-17.5-1.8-15.8-.9L-11 1.4C-9 5-5 7.2 0 7.2Z" fill="${c.body}"/><path d="M9.6-8.2L14.6-5.2L9.2-3.4Z" fill="${c.wing}"/><circle cx="5.4" cy="-6.4" r="5.6" fill="${c.body}"/><rect x="5.9" y="-8.6" width="3.1" height="2.3" rx="1.1" fill="${c.eye}"/><path id="${u}-wing" transform="translate(-2 -2.6)" fill="${c.wing}"/></g><g id="${u}-letter"><rect x="-8" y="-5.4" width="16" height="10.8" rx="1.6" fill="${c.paper}"/><path d="M-6.9-4L0 1L6.9-4" fill="none" stroke="${c.fold}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></g>`; },
    rig: $ => t => {
      const [x, y] = fly(t), air = .7 * Math.cos(TAU * 4 * (t - .1));
      const pitch = tilt(t);
      $('bird').setAttribute('transform', `translate(${x.toFixed(2)} ${(y + air).toFixed(2)}) rotate(${pitch.toFixed(2)}) scale(.86)`);
      const a = beat(t), b = beat(t - .035); $('wing').setAttribute('d', wing(a, b, 15, 3)); $('far').setAttribute('d', wing(a - 20, b - 20, 14, 2.8));
      $('bird').setAttribute('opacity', (smooth(.1, .4, t) * smooth(2.72, 2.42, t)).toFixed(3)); if (t < .5) $('letter').setAttribute('opacity', smooth(.1, .4, t).toFixed(3)); else $('letter').setAttribute('opacity', 1);
      // the envelope hangs from its beak, behind its speed; then it falls, one corner first, and rocks still
      const held = T => { const [X, Y] = fly(T), r = tilt(T) * Math.PI / 180, bx = 12.4 * .86, by = -4.6 * .86; return [X + bx * Math.cos(r) - by * Math.sin(r) + 5, Y + .7 * Math.cos(TAU * 4 * (T - .1)) + bx * Math.sin(r) + by * Math.cos(r) + 5]; };
      let [ex, ey] = held(t), er = track(t, [[0, 15], [.7, 11, io], [1.1, -9, io], [DROP, 2, io]]); const s = t - DROP;
      if (s > 0) { const [hx, hy] = held(DROP), fall = Math.sqrt(2 * (FLOOR - 4.7 - hy) / G), q = s - fall; ex = hx + 2 * smooth(0, fall + .2, s); er = q < 0 ? 2 + 9 * (s / fall) ** 1.5 : 11 * Math.exp(-9 * q) * Math.cos(TAU * 2.6 * q);
        ey = q < 0 ? hy + G * s * s / 2 : FLOOR - 4.7 - (q < .2 ? 1.9 * (1 - ((q - .1) / .1) ** 2) : 0) - Math.abs(Math.sin(er * Math.PI / 180)) * 7; }
      $('letter').setAttribute('transform', `translate(${ex.toFixed(2)} ${ey.toFixed(2)}) rotate(${er.toFixed(2)}) scale(.86)`);
    } };
})();
