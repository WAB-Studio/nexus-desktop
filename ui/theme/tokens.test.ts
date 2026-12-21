// RNF-16: every color pair the components use for text (and the focus ring and accent marks) meets WCAG AA
// in both themes, computed straight from tokens.css.
import { readdirSync, readFileSync } from "node:fs";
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
const studyAid = css.indexOf(".theme-studyaid {");
const studyAidDark = css.indexOf(".theme-studyaid {", studyAid + 1);
const themes = {
  light,
  dark: darkTokens,
  "Meetings light": { ...light, ...block(meetings) },
  "Meetings dark": { ...darkTokens, ...block(meetings), ...block(meetingsDark) },
  "studyAid light": { ...light, ...block(studyAid) },
  "studyAid dark": { ...darkTokens, ...block(studyAid), ...block(studyAidDark) },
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
const text = ["--color-text", "--color-text-muted", "--color-text-faint", "--color-danger", "--color-warning"].flatMap((fg) =>
  backgrounds.map((bg) => [fg, bg]),
);
const onFills = [
  ["--color-on-accent", "--color-accent"],
  ["--color-on-danger", "--color-danger"],
];
// Non-text (WCAG 1.4.11): the focus ring and the selection pill against what they sit on.
const marks = ["--color-focus", "--color-accent"].flatMap((fg) =>
  ["--color-bg", "--color-layer", "--color-surface"].map((bg) => [fg, bg]),
);

const failing = (tokens: Record<string, string>, pairs: string[][], minimum: number) =>
  pairs
    .map(([fg, bg]) => ({ pair: `${fg} on ${bg}`, ratio: contrast(color(tokens, fg), color(tokens, bg)) }))
    .filter(({ ratio }) => ratio < minimum);

for (const [theme, tokens] of Object.entries(themes)) {
  test(`AA contrast in the ${theme} theme`, () => {
    expect(failing(tokens, [...text, ...onFills], 4.5)).toEqual([]);
    expect(failing(tokens, marks, 3)).toEqual([]);
  });
}

test("AA contrast of studyAid's own colors: its green as text, the highlight and the tracks", () => {
  const pages = ["--color-layer", "--color-surface"];
  const over = (names: string[]) => names.flatMap((fg) => pages.map((bg) => [fg, bg]));
  const tracks = [1, 2, 3, 4, 5, 6].map((place) => `--color-track-${place}`);
  for (const theme of ["studyAid light", "studyAid dark"] as const) {
    const green = [...over(["--color-accent", "--color-link", "--color-link-hover"]), ["--color-accent", "--color-selected"]];
    expect(failing(themes[theme], [...green, ["--color-highlight-text", "--color-highlight-tint"]], 4.5)).toEqual([]);
    expect(failing(themes[theme], over(["--color-highlight", ...tracks]), 3)).toEqual([]);
  }
});

test("AA contrast of code, also on the lines a diff adds and removes", () => {
  const over = ["--color-surface", "--color-layer", "--color-control", "--color-success-tint", "--color-danger-tint"];
  for (const tokens of Object.values(themes)) {
    const code = Object.keys(tokens).filter((name) => name.startsWith("--color-code-"));
    expect(code).toHaveLength(9);
    expect(failing(tokens, code.flatMap((fg) => over.map((bg) => [fg, bg])), 4.5)).toEqual([]);
  }
});

// RNF-13: no hand-written color, radius, shadow or spacing outside tokens.css. Allowed: 1px in the visually-hidden
// pattern, and the px of @media and @container queries, where var() can't go.
test("styles and components use tokens, never hand-written values", () => {
  const files = readdirSync(new URL("..", import.meta.url), { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.(css|tsx)$/.test(file) && !/(tokens\.css|\.test\.tsx)$/.test(file));
  const handwritten = files.flatMap((file) =>
    readFileSync(new URL(`../${file}`, import.meta.url), "utf8")
      .split("\n")
      .map((line, i) => ({ at: `${file}:${i + 1}`, line: line.trim() }))
      .filter(({ line }) => !line.startsWith("@media") && !line.startsWith("@container") && !line.startsWith("//"))
      .filter(({ line }) => /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(|\b(?!1px\b)\d*\.?\d+(px|rem)\b/i.test(line))
      .map(({ at, line }) => `${at} ${line}`),
  );
  expect(handwritten).toEqual([]);
});
