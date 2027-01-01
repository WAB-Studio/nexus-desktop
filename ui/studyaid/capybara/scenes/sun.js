// The sun comes up from behind its head; it lifts its face to it, shuts its eyes and basks until told that Claude is back. At night it is the moon.
import { Capy, DRAWING, K } from "../rig";

export default (() => {
  const T = K.track, { bez, N, C } = Capy, soft = bez(.37, 0, .63, 1), heavy = bez(.5, 0, .4, 1), L = 8, R = 50;
  const EYE = K.parse(DRAWING.eye, 2), RAYS = Array.from({ length: 8 }, (_, i) => i * 45);
  // the flat light on brow and snout, in the drawing, which the moon does not give; it slides in from the sun's side
  const LIT = K.parse('M585 240L800 240L800 462L754 462C753 436 748 366 727 338C706 308 652 299 585 278Z', 2);
  const up = t => T(t, [[1, 0], [5.2, 1, soft], [18, 1], [21.4, 0, soft]]);
  const sun = t => { const k = up(t), a = Math.sin(k * Math.PI / 2), b = 1 - Math.cos(k * Math.PI / 2); return [640 + 176 * (.3 * a + .7 * b), 380 - 150 * (.85 * a + .15 * b)]; }; // up first, then out over the snout
  return { duration: 24, phases: { rise: [0, 8], bask: [8, 16], back: [16, 24] },
    markup: (u, night) => {
      const disc = night ? `<circle r="84" fill="${N.halo}"/><circle r="${R}" fill="#efe3bd"/><circle cx="-15" cy="-13" r="11" fill="#dccb9b"/><circle cx="14" cy="17" r="8" fill="#dccb9b"/>`
        : `<g id="${u}-rays" stroke="#eeb03a" stroke-width="13" stroke-linecap="round">${RAYS.map(a => `<path d="M0 -69V-83" transform="rotate(${a})"/>`).join('')}</g><circle r="${R}" fill="#eeb03a"/>`;
      return Capy.markup(u, { back: `<g id="${u}-sun">${disc}</g>`, worn: `<clipPath id="${u}-face"><path id="${u}-faceline"/></clipPath><g clip-path="url(#${u}-face)"><path id="${u}-glow" fill="${night ? 'none' : '#c48c4f'}"/></g><path id="${u}-eye2" fill="${night ? N.eye : C.eye}"/>` }, night); },
    rig: ($, night) => {
      for (const n of ['sun', 'halo', 'mirror']) $('day-' + n)?.setAttribute('display', 'none'); // one sun is enough: the hour's goes
      return t => {
      const p = Capy.idle(t, { bob: 4, ripple: 4, blinks: [22.6] }), h = p.head;
      const look = T(t, [[2, 0], [2.7, 1, soft], [4.6, 1], [6, 0, soft], [16.5, 0], [17, 1, soft], [18.6, 1], [19.6, 0, soft]]); p.eye.y = -9 * look; p.eye.x = 9 * look;
      const lid = T(t, [[4.5, 1], [5.9, .5, soft], [16.1, .5], [17, 1, soft]]) * p.eye.lid, arc = T(t, [[4.5, 0], [5.9, 12, soft], [16.1, 12], [17, 0, soft]]);
      h.rot = T(t, [[2.6, 0], [3.3, 2, soft], [6.6, -10.5, soft], [17.2, -10.5], [20.2, 1.2, soft], [21.4, 0, soft]]);
      h.y = T(t, [[2.6, 0], [3.3, 5, soft], [6.6, -4, soft], [17.2, -4], [20.2, 4, soft], [21.4, 0, soft]]);
      p.ear.rot = T(t, [[5.6, 0], [7, -10, soft], [16.1, -10], [16.45, 3, soft], [17.6, 0, soft]]);
      p.y += T(t, [[4.9, 0], [7.8, 44, heavy], [17.6, 44], [20.8, -2, soft], [22, 0, soft]]); // it lets itself down into the water, and gets up again
      p.breath = T(t, [[8, 0], [11, 15, soft], [11.4, 15], [15.6, 0, soft]]);
      p.eyePath = f => K.warp(EYE, ([x, y]) => f([x + p.eye.x, 331.85 + p.eye.y + (y - 331.85) * lid - arc * (.5 - ((x - 606.3) / 39) ** 2)], 1));
      const ring = (t0, amp) => x => { const r = Math.hypot(x - 480, 150) - 150, s = t - t0 - r / 240; return s <= 0 ? 0 : amp * Math.exp(-r / 260) * K.smooth(0, .3, s) * Math.exp(-1.6 * s) * Math.sin(2 * Math.PI * .7 * s); }, a = ring(6.1, 5 * K.smooth(8, 7.2, t)), b = ring(18.6, -5 * K.smooth(23.5, 21.5, t)); p.water.wave = x => a(x) + b(x);
      const at = Capy.draw($, p, night), s = sun(t), k = T(t, [[3.2, 0], [5.8, 1, soft], [18, 1], [20.4, 0, soft]]);
      $('sun').setAttribute('transform', `translate(${(s[0] - p.x).toFixed(2)} ${(s[1] - p.y).toFixed(2)})`);
      if (!night) $('rays').setAttribute('transform', `rotate(${(t * 45 / L).toFixed(2)})`);
      $('faceline').setAttribute('d', $('body').getAttribute('d')); $('glow').setAttribute('d', K.str(K.warp(LIT, q => at.local([q[0] + 90 * (1 - k), q[1] - 60 * (1 - k)], 1))));
      $('eye2').setAttribute('d', $('eye').getAttribute('d'));
    }; } };
})();
