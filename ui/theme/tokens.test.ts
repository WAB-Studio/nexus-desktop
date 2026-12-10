// RNF-16: every color pair the components use for text (and the focus ring and accent marks) meets WCAG AA
// in both themes, computed straight from tokens.css.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
const dark = css.indexOf("@media (prefers-color-scheme: dark)");

const declarations = (block: string) =>
  Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

const light = declarations(css.slice(0, dark));
const darkTokens = { ...light, ...declarations(css.slice(dark, css.indexOf("}", dark))) };
// Meetings' own look (R5-31), over each theme.
const block = (from: number) => declarations(css.slice(from, css.indexOf("}", from)));
const meetings = css.indexOf(".theme-meetings {");
const meetingsDark = css.indexOf(".theme-meetings {", meetings + 1);
const themes = {
  light,
  dark: darkTokens,
  "Meetings light": { ...light, ...block(meetings) },
  "Meetings dark": { ...darkTokens, ...block(meetings), ...block(meetingsDark) },
};

/** `#rrggbb`, following `var(--x, fallback)` as a window without the Windows accent would. */
function color(tokens: Record<string, string>, name: string): string {
  const value = tokens[name];
  const reference = value?.match(/^var\((--[\w-]+)(?:,\s*(.+))?\)$/);
  if (reference) return reference[1] in tokens ? color(tokens, reference[1]) : reference[2];
  expect(value, name).toMatch(/^#[0-9a-f]{6}$/i);
  return value;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const backgrounds = ["--color-bg", "--color-layer", "--color-surface", "--color-control", "--color-control-hover"];
const text = [
  ...["--color-text", "--color-text-muted", "--color-danger", "--color-warning"].flatMap((fg) =>
    backgrounds.map((bg) => [fg, bg]),
  ),
  // The bar's WordBook card (RF-49).
  ...["--color-text", "--color-text-muted", "--color-parrot-word"].map((fg) => [fg, "--color-parrot-surface"]),
];
const onFills = [
  ["--color-on-accent", "--color-accent"],
  ["--color-on-danger", "--color-danger"],
  ["--color-on-parrot", "--color-parrot"],
];
// Non-text (WCAG 1.4.11): the focus ring and the selection pill against what they sit on.
const marks = ["--color-focus", "--color-accent"].flatMap((fg) =>
  ["--color-bg", "--color-layer", "--color-surface"].map((bg) => [fg, bg]),
);

for (const [theme, tokens] of Object.entries(themes)) {
  test(`AA contrast in the ${theme} theme`, () => {
    const failing = (pairs: string[][], minimum: number) =>
      pairs
        .map(([fg, bg]) => ({ pair: `${fg} on ${bg}`, ratio: contrast(color(tokens, fg), color(tokens, bg)) }))
        .filter(({ ratio }) => ratio < minimum);
    expect(failing([...text, ...onFills], 4.5)).toEqual([]);
    expect(failing(marks, 3)).toEqual([]);
  });
}
