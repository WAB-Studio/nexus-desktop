// It floats with something on or beside it: a `party` hat, a `pumpkin`, and for a course, a `scarf` or `glasses`.
import { Capy } from "../rig";

export default (() => {
  const DAY = { red: '#c94f3d', deep: '#a63c2e', gold: '#eeb03a', cream: '#f0e2c2', orange: '#ee8a2a', dark: '#d9731c', green: '#5d9a62', ink: '#3a2716' };
  const NIGHT = { red: '#8f3436', deep: '#6b2730', gold: '#e8994a', cream: '#b98f5c', orange: '#a9581f', dark: '#874417', green: '#3c7a62', ink: '#ffd27a' };
  const WEARS = {
    party: c => ({ worn: `<path fill="${c.red}" d="M592 286L640 176Q646 166 652 176L696 286Q644 300 592 286Z"/><path fill="${c.gold}" d="M613 238L622 217Q650 226 671 222L679 242Q646 249 613 238ZM628 204L635 187Q648 191 656 186L664 205Q646 210 628 204Z"/><circle cx="646" cy="170" r="17" fill="${c.cream}"/>` }),
    pumpkin: c => ({ front: `<g transform="translate(232 584)"><path fill="${c.dark}" d="M-62 0C-62-36-34-50 0-50S62-36 62 0S36 50 0 50S-62 36-62 0Z"/><path fill="${c.orange}" d="M-30 0C-30-36-16-50 0-50S30-36 30 0S16 50 0 50S-30 36-30 0ZM-62 0C-62-30-48-44-36-46C-46-34-48-16-48 0S-46 34-36 46C-48 44-62 30-62 0ZM62 0C62-30 48-44 36-46C46-34 48-16 48 0S46 34 36 46C48 44 62 30 62 0Z"/><path fill="${c.green}" d="M-9-44C-8-58-2-68 12-74L22-64C12-60 8-54 9-44Z"/></g>` }),
    scarf: c => ({ worn: `<path fill="${c.deep}" d="M470 470C462 500 452 536 436 566L484 578C500 546 508 512 512 484Z"/><path fill="${c.red}" d="M466 416C520 452 590 470 668 458L652 506C580 514 500 496 440 452Z"/>` }),
    glasses: c => ({ worn: `<path fill="none" stroke="${c.ink}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" d="M558 318L520 314M578 300H636Q654 300 654 318V344Q654 364 634 364H580Q558 364 558 344V320Q558 300 578 300ZM654 318Q672 306 690 312"/>` }),
  };
  const make = (/** @type {string} */ what) => ({ duration: 8, phases: { float: [0, 8] },
    markup: (u, night) => Capy.markup(u, WEARS[what](night === true ? NIGHT : DAY), night),
    rig: ($, night) => t => { Capy.draw($, Capy.idle(t, { ripple: 4 }), night); } });
  return Object.assign(make('party'), { of: make });
})();
