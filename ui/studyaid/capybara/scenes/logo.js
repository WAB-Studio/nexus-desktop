// The logo in the header, redrawn for 20 to 32 px: fewer and thicker shapes on a grid of 32. `rig` returns the usual pose(t) with one thing more, pose.state(name):
// 'calm' (a blink every 7 s), 'working' (small bubbles), 'ready' (the eye opens and stays open), 'asleep' (chin down, slow breath), 'still' (nothing moves). It eases from one to another by itself; t grows, in seconds.
// Until state() is called it shows the four, one after another, in `duration` seconds.
import { Capy, K } from "../rig";

export default (() => {
  const { track, smooth, mix } = K, { io } = Capy, D = 34, MODES = ['calm', 'working', 'ready', 'asleep'];
  const DAY = { tile: '#f6ecd9', fur: '#a8743f', eye: '#f6ecd9', pupil: '#3a2716', water: '#1f5c45' }, NIGHT = { tile: '#24406f', fur: '#121a33', eye: '#e6c08a', pupil: '#121a33', water: '#8fd3b0', lit: '#e8994a' };
  const phases = { calm: [0, 8], working: [8, 17], ready: [17, 24], asleep: [24, 34] }, NIGHTWATER = '#4d75ac';
  const n2 = v => v.toFixed(2);
  // h: how far down the head is
  const body = h => `M-2 31V20.6C1 17.6 4.8 15.6 8.4 ${n2(15 + h * .35)}C8.3 ${n2(12.8 + h * .8)} 8.8 ${n2(11.2 + h)} 9.7 ${n2(9.9 + h)}C10.9 ${n2(8 + h)} 12.6 ${n2(7.2 + h)} 14.6 ${n2(7.2 + h)}H21.4C23.7 ${n2(7.2 + h)} 25.2 ${n2(8.8 + h)} 25.2 ${n2(11 + h)}V${n2(15.4 + h)}C25.2 ${n2(17.6 + h)} 23.7 ${n2(19.1 + h)} 21.5 ${n2(19.1 + h)}H20.9C19.9 ${n2(19.1 + h)} 19.3 ${n2(19.8 + h)} 19.3 ${n2(20.8 + h)}V31Z`;
  const light = h => `M30 ${n2(9.6 + h)}H25.4C24 ${n2(11.6 + h)} 23.7 ${n2(13.4 + h)} 23.4 ${n2(14.9 + h)}C23 ${n2(16.6 + h)} 21.2 ${n2(17.2 + h)} 19.6 ${n2(17.7 + h)}C18 ${n2(18.2 + h)} 17.6 ${n2(19.2 + h)} 17.5 ${n2(20.6 + h)}C17.3 ${n2(23.2 + .6 * h)} 16.4 ${n2(24.6 + .6 * h)} 14.6 ${n2(27 + .6 * h)}H30Z`;
  const eye = (cy, open, lid) => { const w = mix(5.4, 5, open), h = Math.max(.9, mix(2.3, 3.9, open) * lid), r = Math.min(w, h) / 2; return `M${n2(17.7 - w / 2 + r)} ${n2(cy - h / 2)}H${n2(17.7 + w / 2 - r)}A${n2(r)} ${n2(r)} 0 0 1 ${n2(17.7 + w / 2 - r)} ${n2(cy + h / 2)}H${n2(17.7 - w / 2 + r)}A${n2(r)} ${n2(r)} 0 0 1 ${n2(17.7 - w / 2 + r)} ${n2(cy - h / 2)}Z`; };
  const BUB = [[28.2, 1.7, 0], [25.4, 1.3, 1.45]], EVERY = 3; // x, radius, when in the turn
  const blink = s => track(s, [[0, 1], [.1, 0, io], [.17, 0], [.38, 1, io]]);
  return { duration: D, viewBox: '0 0 32 32', phases, states: [...MODES, 'still'],
    markup: (u, night) => { const c = night ? NIGHT : DAY, w = night ? NIGHTWATER : c.water;
      return `<clipPath id="${u}-tile"><rect width="32" height="32" rx="7.5"/></clipPath><g clip-path="url(#${u}-tile)"><rect width="32" height="32" fill="${c.tile}"/>${night ? `<clipPath id="${u}-skin"><path id="${u}-skinline"/></clipPath><path id="${u}-body" fill="${c.fur}"/><circle id="${u}-ear" cx="9.9" r="2.5" fill="${c.fur}"/><clipPath id="${u}-air"><rect width="32" height="25.5"/></clipPath><g clip-path="url(#${u}-air)"><g clip-path="url(#${u}-skin)"><path id="${u}-light" fill="${c.lit}"/></g></g>` : `<path id="${u}-body" fill="${c.fur}"/><circle id="${u}-ear" cx="9.9" r="2.5" fill="${c.fur}"/>`}<path id="${u}-eye" fill="${c.eye}"/><path id="${u}-shut" d="M15.4 0Q17.8 1.9 20.2 .3" fill="none" stroke="${c.eye}" stroke-width="1.1" stroke-linecap="round"/><g id="${u}-open"><circle cx="18" r="2.15" fill="${night ? c.eye : c.pupil}"/>${night ? '' : `<circle cx="18.7" cy="-.8" r=".7" fill="${c.eye}"/>`}</g>${BUB.map((_, i) => `<circle id="${u}-bub${i}" cx="${BUB[i][0]}" fill="${w}"/>`).join('')}<rect x="-2" y="25" width="25.4" height="2.7" rx="1.35" fill="${w}"/><rect x="26" y="25" width="9" height="2.7" rx="1.35" fill="${w}"/><rect x="5" y="29.4" width="22" height="4" rx="1.35" fill="${w}"/></g>`; },
    /** @returns {{ (t: number): void, state: (name: string) => void }} */
    rig: ($, night) => {
      let state = null, last = null; const V = { work: [0, 0], open: [0, 0], sleep: [0, 0] }; let since = 0, gone = null;
      const pose = t => {
        if (last === null || t < last) { for (const k in V) V[k] = [0, 0]; last = state ? t : 0; since = 0; gone = null; }
        const at = T => state ?? MODES.findLast(m => phases[m][0] <= T) ?? 'calm';
        for (let n = Math.max(1, Math.min(6e3, Math.ceil((t - last) * 60))), h = (t - last) / n, i = 1; i <= n; i++) { const s = at(last + h * i), goal = { work: +(s === 'working'), open: +(s === 'ready'), sleep: +(s === 'asleep') };
          for (const k in V) { const w = k === 'open' ? 11 : k === 'sleep' ? 2.2 : 5, [x, v] = V[k]; for (let j = 0, q = h / 4; j < 4; j++) { V[k][1] += (w * w * (goal[k] - V[k][0]) - 2 * w * V[k][1]) * q; V[k][0] += V[k][1] * q; } }
          // a turn of bubbles that began is always finished
          const cyc = Math.floor((since + h) / EVERY) !== Math.floor(since / EVERY); if (goal.work || (gone !== null && !cyc)) { since = gone === null ? 0 : since + h; gone = 1; } else { since = 0; gone = null; } }
        last = t; const s = at(t), open = V.open[0], sleep = V.sleep[0], quiet = s === 'still' ? 0 : 1;
        const breath = sleep * .5 * (1 - Math.cos(2 * Math.PI * t / 5)) / 2 * quiet, h = -1 * open + 5.4 * sleep - breath, lid = (quiet ? blink((t + 4) % 7) : 1) * (1 - .8 * sleep) * (1 - .25 * V.work[0]);
        const d = body(h); $('body').setAttribute('d', d); if (night) { $('skinline').setAttribute('d', d); $('light').setAttribute('d', light(h)); }
        $('ear').setAttribute('cy', n2(8.9 + h - .5 * open + .5 * sleep)); const cy = 11.6 + h, put = (n, y, k, o) => { $(n).setAttribute('transform', `translate(0 ${n2(y)}) scale(1 ${n2(k)})`); $(n).setAttribute('opacity', n2(o)); }; // a dash while calm, a round eye when ready, an arc asleep
        $('eye').setAttribute('d', eye(cy + .6 * sleep, 0, lid * smooth(.45, .1, open))); $('eye').setAttribute('opacity', n2(smooth(.5, .4, open) * smooth(.85, .7, sleep))); put('open', cy + .2, Math.max(.1, smooth(.45, .95, open) * lid), smooth(.4, .5, open)); put('shut', cy - .2, 1, smooth(.7, .85, sleep));
        BUB.forEach(([, r, d0], i) => { const q = gone === null ? -1 : since % EVERY - d0, k = q / 1.5, b = $('bub' + i), top = i ? 20.9 : 12.5; b.setAttribute('cy', n2(26.5 + (top - 26.5) * k * (.55 + .45 * k))); b.setAttribute('r', k <= 0 || k >= 1 ? 0 : n2(r * smooth(0, .25, k) * (1 + .25 * smooth(.9, 1, k)))); b.setAttribute('opacity', n2(smooth(1, .9, k))); });
      };
      pose.state = name => { state = name; }; return pose;
    } };
})();
