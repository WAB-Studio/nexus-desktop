// A small bird flies in over the back, lands on the head, looks about, dozes there with the capybara for as long as it is told, and leaves.
import { Capy, K } from "../rig";
import { answer, place, slots, touches } from "./touches";

export default (() => {
  const { io } = Capy, { track, smooth, mix, rot } = K;
  // body, near wing (and beak, legs), far wing
  const DAY = { body: '#d4623f', wing: '#a3432a', far: '#e7a283', eye: Capy.C.eye }, NIGHT = { body: Capy.N.dark, wing: '#0b1024', far: '#1b2c56', eye: Capy.N.eye }, SIZE = 1.2;
  const PERCH = [648, 281], LAND = 3.5, LEAP = 12.5, GONE = 13.7, COME = LAND - 2.15;
  // Asleep, all stands still but what breathes, every 4 s: `doze` is those seconds, once, and may repeat. The rest is timed without them.
  const DOZE = [9.7, 13.7], awake = t => t - K.clamp(t - DOZE[0], 0, DOZE[1] - DOZE[0]);
  // A clamped cubic spline through timed keys [t, v]: continuous acceleration, chosen speeds at both ends.
  const spline = (keys, v0, v1) => {
    const n = keys.length - 1, h = i => keys[i + 1][0] - keys[i][0], s = i => (keys[i + 1][1] - keys[i][1]) / h(i), m = [v0], c = [0], d = [v0];
    for (let i = 1; i < n; i++) { const a = h(i), b = 2 * (h(i - 1) + h(i)), e = h(i - 1), r = 3 * (a * s(i - 1) + e * s(i)), q = b - a * c[i - 1]; c[i] = e / q; d[i] = (r - a * d[i - 1]) / q; }
    m[n] = v1; for (let i = n - 1; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
    return t => { if (t <= keys[0][0]) return keys[0][1]; if (t >= keys[n][0]) return keys[n][1]; let i = 0; while (t > keys[i + 1][0]) i++;
      const H = h(i), k = (t - keys[i][0]) / H, k2 = k * k, k3 = k2 * k; return (2 * k3 - 3 * k2 + 1) * keys[i][1] + (k3 - 2 * k2 + k) * H * m[i] + (3 * k2 - 2 * k3) * keys[i + 1][1] + (k3 - k2) * H * m[i + 1]; };
  };
  // Flight, as distance from the perch.
  const inX = spline([[COME, -580], [LAND - 1.55, -350], [LAND - 1, -172], [LAND - .5, -52], [LAND, 0]], 390, 25), inY = spline([[COME, -16], [LAND - 1.55, 24], [LAND - 1, -20], [LAND - .5, -35], [LAND, 0]], 90, 120);
  const outX = spline([[LEAP, 0], [LEAP + .4, 50], [LEAP + .8, 152], [GONE, 340]], 80, 510), outY = spline([[LEAP, 0], [LEAP + .4, -42], [LEAP + .8, -94], [GONE, -200]], -112, -300);
  const offset = t => t < LAND ? [inX(t), inY(t)] : t > LEAP ? [outX(t), outY(t)] : [0, 0];
  const ride = t => t < LAND ? smooth(LAND - .9, LAND - .1, t) : t > LEAP ? smooth(LEAP + .7, LEAP, t) : 1;
  // Wings: angle in degrees, 90 up, 180 back, 250 down; 190 lies folded on the flank.
  const wingAngle = t => {
    const open = track(t, [[LAND + .1, 1], [LAND + .5, 0, io], [LEAP - .3, 0], [LEAP - .05, 1, io]]);
    const beat = track(t, [[LAND - 1.6, 42], [LAND - 1.25, 5, io], [LAND - 1.05, 5], [LAND - .7, 42, io], [LAND - .15, 40], [LAND + .15, 0, io], [LEAP - .1, 0], [LEAP + .15, 40, io]]);
    const mid = track(t, [[LAND - 1.6, 172], [LAND - 1.25, 150, io], [LAND - 1.05, 150], [LAND - .7, 168, io], [LAND - .1, 160], [LAND + .1, 135, io], [LAND + .5, 190, io], [LEAP - .42, 190], [LEAP - .03, 128, io], [LEAP + .22, 176, io]]);
    const phase = t < 8 ? (t - LAND) * 3.3 : (t - LEAP) * 3.3 + .25;
    return { open, a: mid - beat * Math.sin(2 * Math.PI * phase) };
  };
  const closed = pts => { const n = pts.length, P = i => pts[(i + n) % n]; let d = 'M' + P(0).map(v => v.toFixed(2)).join(' ');
    for (let i = 0; i < n; i++) { const [a, b, c, e] = [P(i - 1), P(i), P(i + 1), P(i + 2)]; d += 'C' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(v => v.toFixed(2)).join(' '); } return d + 'Z'; };
  const dir = a => [Math.cos(a * Math.PI / 180), -Math.sin(a * Math.PI / 180)];
  const wing = (a, tip, open, root) => { const L = mix(34, 62, open), w = mix(8, 11, open), u = dir(a), v = dir(tip), q = [root[0] + u[0] * L * .5, root[1] + u[1] * L * .5], e = [q[0] + v[0] * L * .5, q[1] + v[1] * L * .5];
    const off = (p, d, k) => [p[0] - d[1] * k, p[1] + d[0] * k], back = [root[0] - u[0] * w * .8, root[1] - u[1] * w * .8];
    return closed([back, off(root, u, w), off(q, u, w), e, off(q, v, -w), off(root, u, -w)]); };
  // The front of the body is a circle, like the head, so the night's lit plane can stay on the lantern's side whatever the bird's tilt.
  const BODY = K.parse('M1 0A21 21 0 0 0 22-21A21 21 0 0 0 1-42C-9-42-16-40-24-35L-47-35C-53-35-55-28-50-25L-35-17C-30-8-16 0 1 0Z', 1);
  const lit = ([x, y], rx, ry) => { const P = d => { const a = d * Math.PI / 180; return (x + rx * Math.cos(a)).toFixed(2) + ' ' + (y + ry * Math.sin(a)).toFixed(2); }, A = k => `A${(rx * k).toFixed(2)} ${(ry * k).toFixed(2)} 0 0 `; return `M${P(-64)}${A(1)}1 ${P(92)}${A(1.3)}0 ${P(-64)}Z`; };
  const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  const bar = (x, y, w, h) => { const r = Math.min(w, h) / 2; return `M${(x - w / 2).toFixed(2)} ${y.toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${r.toFixed(2)} ${-r.toFixed(2)}h${(w - 2 * r).toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 0 ${(2 * r).toFixed(2)}h${(2 * r - w).toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${-r.toFixed(2)} ${-r.toFixed(2)}Z`; };
  const bird = ($, night, time, sigh, at, head) => {
    const t = time > GONE + .5 ? COME : K.clamp(time, COME, GONE); $('bird').setAttribute('opacity', night ? (time > COME && time < GONE ? 1 : 0) : (K.smooth(1.4, 1.8, time) * K.smooth(13.2, 12.9, time)).toFixed(3)); // it goes back to where it comes in from unseen
    const o = offset(t), k = ride(t), p = at(PERCH, 1), set = (n, d) => $(n).setAttribute('d', d);
    const x = mix(PERCH[0], p[0], k) + o[0], y = mix(PERCH[1] - 5, p[1], k) + o[1];
    $('bird').setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${(head.rot * k).toFixed(3)}) scale(${SIZE})`);
    // legs: 7 when standing, 0 when it sits or crouches; tucked in flight
    const leg = track(t, [[LAND, 8], [LAND + .13, 1.5, 'out2'], [LAND + .6, 7, io], [7.3, 7], [8.1, 0, io], [11.3, 0], [11.85, 7, io], [LEAP - .5, 7], [LEAP - .18, 0, io], [LEAP, 8.5, 'in2']]);
    const tuck = track(t, [[LAND - .4, 1], [LAND - .1, 0, io], [LEAP + .05, 0], [LEAP + .3, 1, io]]);
    const pitch = track(t, [[COME, 8], [LAND - 1, -12, io], [LAND - .25, -26, io], [LAND + .45, 0, io], [LEAP - .5, 0], [LEAP - .16, 8, io], [LEAP + .25, -24, io], [GONE, -14, io]]);
    const sit = track(t, [[7.3, 0], [8.1, 1, io], [11.3, 1], [11.85, 0, io]]), nap = sigh * smooth(8, 8.8, t) * smooth(11.2, 10.6, t);
    const fat = 1 + .07 * sit + .012 * nap, tall = 1 - .05 * sit + .015 * nap;
    const B = q => { const r = rot([q[0] * fat, q[1] * tall], [0, -14], pitch); return [r[0], r[1] - leg]; };
    set('b-body', K.str(K.warp(BODY, B)));
    const turn = track(t, [[4.7, 1], [4.84, -1, io], [5.7, -1], [5.84, 1, io]]), tilt = track(t, [[6.4, 0], [6.53, 1, io], [7.0, 1], [7.2, 0, io]]);
    const h = B([13 - 2 * sit + 1.5 * turn, -40 + 6 * sit]), R = 16.5; set('b-head', circle(+h[0].toFixed(2), +h[1].toFixed(2), R));
    const ray = B([1, -21]); if (night) { set('b-lit', lit(ray, 21 * fat, 21 * tall)); set('b-headlit', lit(h, R, R)); }
    const nod = pitch * .35 + 16 * tilt + 10 * sit - 5 * (1 - turn), H = (dx, dy) => rot([h[0] + dx, h[1] + dy], h, nod * turn);
    const beak = k => closed([H((R - 3) * k, -5), H((R + 11) * k, 1), H((R - 3) * k, 6)]);
    set('b-beak', beak(turn)); if (night) set('b-beaklit', beak(Math.max(0, turn)));  // turned away from the lantern the lit beak is behind the head
    const lid = track(t, [[8.3, 1], [8.7, 0, io], [11.0, 0], [11.25, 1, io]]), e = H((night ? 3.5 : 6) * turn, -3);
    set('b-eye', bar(e[0], e[1], 9.5, 2.4 + 4.2 * lid));
    const W = wingAngle(t), T = wingAngle(t - .05).a, root = B([mix(7, 3, W.open), mix(-24, -30, W.open)]), lean = -pitch;
    set('b-wing', wing(W.a + lean, T + lean, W.open, root)); set('b-far', wing(W.a + lean - 16 * W.open, T + lean - 16 * W.open, W.open, [root[0] + 4 * W.open, root[1]]));
    set('b-legs', [-5, 6].map(lx => { const f = -12 * tuck; return `M${lx - 3} ${f - 14}V${f - 3}a3 3 0 0 0 6 0V${f - 14}Z`; }).join(''));
  };
  const shapes = (u, c, night) => { const f = (n, fill) => `<path id="${u}-b-${n}" fill="${fill}"/>`, w = Capy.N.warm;
    return `<g id="${u}-bird">${f('far', c.far)}${f('legs', c.wing)}${f('body', c.body)}${night ? f('lit', w) : ''}${f('beak', c.wing)}${night ? f('beaklit', w) : ''}${f('head', c.body)}${night ? f('headlit', w) : ''}${f('eye', c.eye)}${f('wing', c.wing)}</g>`; };
  // `time`, the scene's; `t`, without the seconds of `doze`.
  const pose = (time, t) => {
    const p = Capy.idle(time, { bob: 4, ripple: 4, blinks: [18.9] });
    p.ear.rot = track(t, [[LAND - 1, 0], [LAND - .72, -6, io], [LAND + .3, -6], [LAND + 1, 0, io]]);
    p.head.y = track(t, [[LAND, 0], [LAND + .24, 7, 'out2'], [LAND + 1.15, 2, io], [4.9, 2], [5.9, -1.5, io], [7.5, -1.5], [9.1, 4, io], [LEAP - .18, 4], [LEAP + .06, 6.5, io], [LEAP + .95, -3.5, io], [14.4, 0, io]]);
    p.head.rot = track(t, [[LAND + .03, 0], [LAND + .28, 1.6, 'out2'], [LAND + 1.2, .3, io], [4.8, .3], [5.9, -1.6, io], [7.5, -1.6], [9.2, 1.6, io], [LEAP - .05, 1.6], [LEAP + 1.05, -1.5, io], [14.5, 0, io]]);
    p.y += track(t, [[LAND + .08, 0], [LAND + .42, 2.8, io], [LAND + 1.5, 0, io]]);
    p.breath = track(t, [[8.2, 0], [DOZE[0], 1.6, io], [11.3, 0, io]]) * (t === DOZE[0] ? (1 + Math.cos(Math.PI * (time - DOZE[0]) / 2)) / 2 : 1);
    p.eye.y = track(t, [[LAND + .1, 0], [LAND + .4, -13, io], [7.6, -13], [8.3, 0, io], [LEAP + .25, 0], [LEAP + .55, -8, io], [13.5, -8], [14.1, 0, io]]);
    p.eye.x = track(t, [[LAND + .1, 0], [LAND + .4, 6, io], [7.6, 6], [8.3, 0, io], [LEAP + .25, 0], [LEAP + .6, 14, io], [13.5, 14], [14.1, 0, io]]);
    p.eye.lid *= track(t, [[8.5, 1], [9.2, .3, io], [LEAP + .12, .3], [LEAP + .42, 1, io]]);
    const ring = (x, t0, a) => { const k = t - t0 - Math.abs(x - 474) / 420; return k <= 0 || k > 2 ? 0 : a * Math.sin(k * Math.PI * 2 / 1) * Math.exp(-2 * k) * smooth(0, .25, k) * smooth(2, 1.2, k); };
    p.water.wave = x => ring(x, LAND + .15, 3) + ring(x, LEAP + .3, -2);
    return p;
  };
  return { duration: 20, touches, phases: { arrive: [0, 4.7], look: [4.7, 7.3], settle: [7.3, DOZE[0]], doze: DOZE, leave: [DOZE[1], 20] },
    markup: (u, night) => { const touched = slots(u, night); return Capy.markup(u, { ...touched, front: touched.front + shapes(u, night ? NIGHT : DAY, night) }, night); },
    rig: ($, night) => (time, touch) => {
      const t = awake(time), poseAt = touch => answer(pose(time, t), touch), p = poseAt(touch), at = Capy.draw($, p, night);
      place($, p, at, touch, poseAt); bird($, night, t, Math.sin(Math.PI * time / 2), at, p.head);
    } };
})();
