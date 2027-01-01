// The pups swim past in a line, one for each unit. It hears them, bows to watch them go by; the last one stops to look up at it, and goes after the others.
// `of`, how many, 2 to 8: its duration and phases grow with them.
import { Capy, K } from "../rig";

export default (() => {
  const { track: T, smooth, mix, clamp, parse, warp, rot, str } = K, { C, N, bez, LAMPX } = Capy, soft = bez(.37, 0, .63, 1);
  const LINE = 728, START = .5, IN = -210, STOP = 640, WAIT = 2; // LINE: their own waterline, nearer than its; IN: where the first one starts, out of the widest frame; STOP: where the last one waits
  // A pup at its own waterline, facing right: head (it can turn by itself), back and a little rump. 0 is the middle of its body.
  const PUP = parse('M8-89C12-91.500 17-92.500 24-92.500H52C63-92.500 70-85 70-74V-55C70-44 63-38 53-38H47C41-38 37-34 37-28V16H-66V2C-66-14-54-28-38-35C-28-40-16-43-7-43C-8-56-6-66-3-72C-13-74-16-86-9-93C-3-99 6-97 8-89Z', 2);
  const E = parse('M28-79.5H46A2.8 2.8 0 0 1 46-73.9H28A2.8 2.8 0 0 1 28-79.5Z'), NECK = [18, -46], headOf = ([x, y]) => smooth(.25, .75, ((x + 20) * .35 + (-34 - y)) / 46);
  const LIT = parse('M90-76H66C67-62 62-52 50-47C36-44 30-38 28-26C25-8 14 6 2 20H90Z', 2);
  const WAYS = [[1.06, 0, 0], [1.2, 3, 0], [.94, 0, -9], [1.12, 17, 4], [1, 4, -4], [1.18, 0, 5], [.96, 12, 0]]; // each pup its own: size, how deep it swims, how it holds its head
  const throat = p => { const f = Capy.local({ ...p, map: null }); return (q, w) => { const m = f(q, w); if (w === undefined) m[0] += (q[0] - m[0]) * smooth(600, 645, q[0]) * smooth(725, 664, q[0]) * smooth(430, 462, q[1]); return m; }; };
  const make = units => {
    const n = clamp(Math.round(units), 2, 8), gap = n > 5 ? 142 : 160, SPEED = 180 + 8 * n, first = i => IN - gap * i, last = n - 1, cruise = (i, t) => first(i) + SPEED * (t - START);
    const HALT = START + (STOP - first(last)) / SPEED, GO = HALT + WAIT, END = GO + 2.6, D = Math.ceil((END + 1) * 2) / 2, beat = D / Math.round(D / 4);
    // The last one slows down, waits, and hurries off.
    const lag = t => { const a = HALT - .5, b = HALT + .5; if (t < a) return cruise(last, t); if (t < b) { const u = t - a; return cruise(last, a) + SPEED * (u - u * u / 2); } if (t < GO) return STOP; const u = t - GO; return STOP + (u < .6 ? 250 * u * u : 90 + 300 * (u - .6)); };
    const where = (i, t) => i === last ? lag(t) : cruise(i, t);
    return { duration: D, phases: { pass: [0, HALT - .5], last: [HALT - .5, GO], leave: [GO, D] },
      markup: (u, night) => Capy.markup(u, { top: Array.from({ length: n }, (_, i) => { const k = `${u}-pup${i}`; return `<g id="${k}"><clipPath id="${k}-dry"><path d="M-110-140H130V2H-110Z"/></clipPath><g clip-path="url(#${k}-dry)"><g id="${k}-swim"><path id="${k}-body" fill="${night ? '#0c1228' : C.body}"/>${night ? `<clipPath id="${k}-skin"><path id="${k}-skinline"/></clipPath><g clip-path="url(#${k}-skin)"><path id="${k}-light" fill="${N.warm}"/></g>` : ''}<path id="${k}-eye" fill="${night ? N.eye : C.eye}"/></g></g></g><g id="${k}-wake">${night ? `<path d="M-84-1C-60-7 50-7 82 0C56 8-56 8-84-1Z" fill="${N.halo}"/><path d="M-62 17C-40 12 20 12 42 17C20 23-40 23-62 17Z" fill="#0c1228"/>` : `<path d="M-66-16H66A16 16 0 0 1 66 16H-66A16 16 0 0 1-66-16Z" fill="${C.water}"/>`}</g>`; }).reverse().join('') }, night),
      rig: ($, night) => t => {
        const p = Capy.idle(t, { bob: beat, ripple: beat, blinks: [.9, HALT + 1.25, D - .7] }), h = p.head, see = START + (300 - IN) / SPEED, bye = GO + .9;
        h.rot = T(t, [[see - .5, 0], [see + .7, 6, soft], [HALT - .3, 7, soft], [HALT + .9, 11, soft], [GO + .1, 11], [GO + 1, 3, soft], [D - .3, 0, soft]]);
        h.y = T(t, [[see - .5, 0], [see + .7, 9, soft], [HALT - .3, 10, soft], [HALT + .9, 32, soft], [GO + .1, 32], [GO + 1.1, 4, soft], [D - .3, 0, soft]]); h.x = -1.1 * h.rot;
        p.ear.rot = T(t, [[START + .2, 0], [START + .45, -8, soft], [START + 1, -3, soft], [see + .8, 0, soft]]);
        p.eye.x = T(t, [[see - .7, 0], [see - .2, -9, soft], [HALT - .8, 8, soft], [HALT + .4, 10, soft], [GO + .3, 10], [bye, 16, soft], [D - 1, 16], [D - .4, 0, soft]]); p.eye.y = T(t, [[see - .7, 0], [see - .2, 7, soft], [GO + .3, 8], [bye, 5, soft], [D - 1, 5], [D - .4, 0, soft]]);
        p.y += T(t, [[HALT, 0], [HALT + 1, 7, soft], [GO + .2, 7], [GO + 1.4, 0, soft]]);
        p.map = throat(p);
        p.water.wave = X => 5 * Math.min(1, Array.from({ length: n }, (_, i) => Math.exp(-(((X - where(i, t)) / 75) ** 2))).reduce((a, b) => a + b)) * smooth(D, D - .5, t);
        const busy = smooth(START + .2, START + 1.2, t) * smooth(GO + 2.4, GO + 1.2, t), W = p.water.parts; W['ripple-2'].opacity = mix(W['ripple-2'].opacity, .28, busy); for (const m of ['dash-1', 'dash-2']) W[m].opacity = mix(W[m].opacity, 1, busy); W['dash-2'].left = -20 * busy;
        Capy.draw($, p, night);
        for (let i = 0; i < n; i++) { const id = m => $('pup' + i + m), x = Math.min(where(i, t) + (i === last ? 0 : 7 * Math.sin(2 * Math.PI * (t / 2.3 + i * .41))), 1300), still = i === last ? T(t, [[HALT - .4, 0], [HALT + .4, 1, soft], [GO - .15, 1], [GO + .25, 0, soft]]) : 0;
          const [s, low, look] = WAYS[i === last ? 0 : i % WAYS.length], ph = t / .9 + i * .37, stroke = Math.sin(2 * Math.PI * ph) * (1 - .8 * still), up = i === last ? T(t, [[HALT + .2, 0], [HALT + .8, 1, soft], [GO - .2, 1], [GO + .2, -.25, soft], [GO + .8, 0, soft]]) : 0;
          const nod = -17 * up + 2.6 * stroke + look * smooth(-.6, .8, Math.sin(t * 1.3 + i * 2));
          id('').setAttribute('transform', `translate(${x.toFixed(2)} ${(LINE + p.water.wave(x) * .3).toFixed(2)}) scale(${s.toFixed(3)})`);
          id('-swim').setAttribute('transform', `translate(0 ${(3 * stroke + 3 + low - 5 * up).toFixed(2)}) rotate(${(-2 * Math.sin(2 * Math.PI * ph - .9) * (1 - .8 * still)).toFixed(2)})`);
          const f = (q, w) => { const k = w ?? headOf(q), r = rot(q, NECK, nod * k); return [r[0] + k * (2 * stroke - 3 * up), r[1]]; }, d = str(warp(PUP, q => f(q)));
          id('-body').setAttribute('d', d); id('-eye').setAttribute('d', str(warp(E, q => f(q, 1))));
          if (night) { const side = mix(.55, 1, clamp((LAMPX - 20 - x) / 130)); id('-skinline').setAttribute('d', d); id('-light').setAttribute('d', str(warp(LIT, q => { const r = f(q); return [r[0] + 60 * (1 - side), r[1]]; }))); }
          id('-wake').setAttribute('transform', `translate(${(x - 3 * stroke).toFixed(2)} ${(LINE + p.water.wave(x) * .3).toFixed(2)}) scale(${(1 + .03 * stroke).toFixed(4)} 1)`);
        }
      } };
  };
  return Object.assign(make(4), { of: make });
})();
