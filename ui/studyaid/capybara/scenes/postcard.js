// The postcard, still, 1200 x 630, day only: the capybara in its pond, looking at the room for the text (x 660 to 1130, y 80 to 400). Fixed colours, its own background.
import { DRAWING } from "../rig";

/** The text's colours, over its own background in any theme. */
export const INK = { text: '#2b2118', muted: '#75685a', accent: '#1f5c45' };

export default (() => {
  const c = { sky: '#f4f0e8', sun: '#f2dca6', body: '#a8743f', eye: '#f4f0e8', water: '#1f5c45', deep: '#2c7357', lily: '#6aa468', shade: '#4f8a56', pink: '#e79aa0', heart: '#f2bf4a', cat: '#7c4b28' };
  const S = .98, at = (x, y) => [x * S - 90, y * S - 108], SEA = at(0, 618)[1];
  const lily = (x, y, s, flower) => `<g transform="translate(${x} ${y}) scale(${s})"><path fill="${c.lily}" d="M0 0L52 -9C66 2 44 17 0 17C-44 17 -62 8 -62 0C-62 -9 -42 -17 0 -17C14 -17 26 -16 36 -14Z"/>${flower ? `<path fill="${c.pink}" d="M-14 -6C-40 -14 -44 -32 -38 -38C-26 -38 -16 -28 -14 -18C-18 -34 -12 -50 -4 -56C6 -50 12 -34 8 -18C10 -28 20 -38 32 -38C38 -30 32 -12 6 -6Z"/><circle cx="-4" cy="-14" r="8" fill="${c.heart}"/>` : ''}</g>`;
  const reed = (x, h, lean, w, cat) => { const X = x + lean, Y = SEA - h; return `<path fill="${cat ? c.shade : c.lily}" d="M${x - w} ${SEA + 20}C${x - w} ${SEA - h * .5} ${X - w * .5} ${Y + h * .25} ${X} ${Y}C${X + w * .7} ${Y + h * .25} ${x + w} ${SEA - h * .5} ${x + w} ${SEA + 20}Z"/>${cat ? `<rect x="-11" y="-36" width="22" height="72" rx="10" fill="${c.cat}" transform="translate(${x + lean * .86} ${Y + 34}) rotate(${(lean / h * 70).toFixed(1)})"/>` : ''}`; };
  const bar = (x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="16" rx="8" fill="${c.deep}"/>`;
  return { duration: 0, viewBox: '0 0 1200 630',
    markup: u => `<rect width="1200" height="630" fill="${c.sky}"/><circle cx="446" cy="312" r="252" fill="${c.sun}"/>${reed(84, 250, -16, 13)}${reed(126, 330, -10, 8, 1)}${reed(52, 180, -22, 13)}<g transform="translate(-90 -108) scale(${S})"><path fill="${c.body}" d="${DRAWING.body.replace('V625', 'V690')}"/><path fill="${c.eye}" d="${DRAWING.eye}"/></g>${reed(164, 165, 12, 13)}<rect y="${SEA.toFixed(1)}" width="1200" height="200" fill="${c.water}"/>${bar(196, SEA + 24, 320)}${bar(560, SEA + 24, 92)}${bar(250, SEA + 56, 190)}${bar(820, SEA + 30, 250)}${bar(700, SEA + 84, 180)}${bar(60, SEA + 92, 130)}${bar(1010, SEA + 74, 120)}${lily(724, SEA + 44, .95, 1)}${lily(1098, SEA + 46, 1.05, 0)}${lily(540, SEA + 92, 1.1, 0)}${lily(956, SEA + 92, .9, 1)}`,
    rig: () => () => {} };
})();
