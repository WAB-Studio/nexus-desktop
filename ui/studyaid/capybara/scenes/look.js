// It looks where it is told: `look(x, y)`, a direction from -1 to 1 (x: right is +, y: down is +; 0, 0 is the still drawing).
// The eye goes first, the head follows, the ear comes last, each like a damped weight.
import { Capy, K } from "../rig";
import { earAt, tuck } from "./touches";

export default (() => {
  const { smooth, clamp } = K;
  // A critically damped follower: speed starts at zero, no overshoot.
  const follower = w => { let x = 0, v = 0; return { to: (goal, dt) => { const n = Math.ceil(dt * 240); for (let i = 0; i < n; i++) { const h = dt / n; v += (w * w * (goal - x) - 2 * w * v) * h; x += v * h; } return x; }, reset: () => { x = v = 0; } }; };
  // The pose for a settled direction of eye, head and ear.
  const set = (p, eye, head, ear) => {
    const down = Math.max(0, head.y), up = Math.max(0, -head.y);
    p.eye.x += (eye.x < 0 ? 26 : 17) * eye.x; p.eye.y += eye.y < 0 ? 15 * eye.y : 11 * eye.y; p.eye.lid *= 1 + .18 * Math.max(0, -eye.y) - .15 * Math.max(0, eye.y);
    p.head.rot = -7 * up + 8 * down - (head.x < 0 ? 3 : 1.5) * head.x * (1 - down); p.head.x = (head.x < 0 ? 19 - 9 * down : 10) * head.x - 9 * down; p.head.y = -5 * up + 13 * down;
    const turn = -13 * up + 8 * down - 12 * Math.max(0, -ear.x) + 6 * Math.max(0, ear.x), f = Capy.local(p); p.turn = 1.5 * turn;
    // the throat stays over the chest when the head bows
    p.map = (q, w) => { const m = f(w === undefined ? tuck(q, smooth(0, 4, Math.abs(turn))) : q, w); if (w === undefined) m[0] += (q[0] - m[0]) * smooth(600, 645, q[0]) * smooth(725, 664, q[0]) * smooth(430, 462, q[1]); return m; };
    return p;
  };
  return { duration: 12,
    markup: (u, night) => Capy.markup(u, { worn: `<circle id="${u}-ear" r="27.5" fill="${night ? Capy.N.dark : Capy.C.body}"/>` }, night),
    rig: ($, night) => {
      const parts = { eye: 13, head: 5, ear: 7 }, F = Object.fromEntries(Object.entries(parts).map(([k, w]) => [k, { x: follower(w), y: follower(w) }])); let goal = [0, 0], last = 0;
      const pose = t => {
        if (t < last) { for (const f of Object.values(F)) { f.x.reset(); f.y.reset(); } last = t; }
        const at = {}; // small steps, so that a jump in t (a tab that comes back) also lands where it should
        for (let n = Math.max(1, Math.ceil((t - last) * 60)), i = 1, h = (t - last) / n; i <= n; i++) { for (const k in F) at[k] = { x: F[k].x.to(goal[0], h), y: F[k].y.to(goal[1], h) }; }
        last = t; const p = set(Capy.idle(t, { bob: 4, ripple: 4, blinkEvery: 6 }), at.eye, at.head, at.ear), on = Capy.draw($, p, night); const [ex, ey] = earAt(on.local, p.turn); $('ear').setAttribute('cx', ex.toFixed(2)); $('ear').setAttribute('cy', ey.toFixed(2));
      };
      pose.look = (x, y) => { goal = [clamp(x, -1, 1), clamp(y, -1, 1)]; };
      return pose;
    } };
})();
