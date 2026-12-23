import * as monaco from "./monaco";

/** Monaco's names for each kind of token. */
const RULES: Record<string, string[]> = {
  "--color-code-keyword": ["keyword", "tag"],
  "--color-code-string": ["string", "string.value.json", "variable.source.md"],
  "--color-code-number": ["number", "constant"],
  "--color-code-type": ["type", "namespace", "keyword.md"],
  "--color-code-function": ["predefined", "annotation", "string.escape"],
  "--color-code-comment": ["comment"],
  "--color-code-variable": ["identifier", "variable"],
  "--color-code-meta": ["metatag", "regexp", "variable.md"],
  "--color-code-attribute": [
    "attribute.name",
    "attribute.value",
    "variable.predefined",
    "string.key.json",
    "string.link.md",
    "type.yaml",
  ],
  "--color-text": ["", "operator", "delimiter"],
};
const STYLES: Record<string, string> = { comment: "italic", "keyword.md": "bold" };

const COLORS: Record<string, string> = {
  "editor.background": "--color-surface",
  "editor.foreground": "--color-text",
  "editorGutter.background": "--color-surface",
  "editor.lineHighlightBackground": "--color-subtle-hover",
  "editor.lineHighlightBorder": "--color-subtle-hover",
  "editor.selectionBackground": "--color-selection",
  "editor.inactiveSelectionBackground": "--color-subtle-hover",
  "editorCursor.foreground": "--color-accent",
  "editorLineNumber.foreground": "--color-text-faint",
  "editorLineNumber.activeForeground": "--color-text",
  "editorLink.activeForeground": "--color-link",
  "editorError.foreground": "--color-danger",
  "editorWidget.background": "--color-surface",
  "editorWidget.foreground": "--color-text",
  "editorWidget.border": "--color-control-border",
  "editorSuggestWidget.selectedBackground": "--color-selected",
  "editorSuggestWidget.selectedForeground": "--color-text",
  "editorSuggestWidget.highlightForeground": "--color-link",
  "editorSuggestWidget.focusHighlightForeground": "--color-link",
  "input.background": "--color-control",
  "input.foreground": "--color-text",
  "input.border": "--color-control-border",
  "menu.background": "--color-surface",
  "menu.foreground": "--color-text",
  "menu.border": "--color-control-border",
  "menu.selectionBackground": "--color-selected",
  "menu.selectionForeground": "--color-text",
  "menu.separatorBackground": "--color-border",
  "list.hoverBackground": "--color-subtle-hover",
  "list.focusBackground": "--color-selected",
  "list.focusForeground": "--color-text",
  "scrollbarSlider.background": "--color-scrollbar",
  "scrollbarSlider.hoverBackground": "--color-text-faint",
  "scrollbarSlider.activeBackground": "--color-text-faint",
  "widget.shadow": "--color-border",
  focusBorder: "--color-focus",
};

const dark = matchMedia("(prefers-color-scheme: dark)");
const pixel = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;

/** A token as Monaco takes it, `#rrggbbaa`, whatever it is written as. */
function hex(probe: HTMLElement, token: string) {
  probe.style.color = `var(${token})`;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = getComputedStyle(probe).color;
  pixel.fillRect(0, 0, 1, 1);
  return `#${[...pixel.getImageData(0, 0, 1, 1).data].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/** Monaco has one theme for all its editors: that of where `host` is, from the tokens, while it shows. */
export function followTheme(host: HTMLElement) {
  const apply = () => {
    const probe = host.appendChild(document.createElement("span"));
    monaco.editor.defineTheme("nexus", {
      base: dark.matches ? "vs-dark" : "vs",
      inherit: true,
      rules: Object.entries(RULES).flatMap(([token, names]) => {
        const foreground = hex(probe, token).slice(1, 7);
        return names.map((name) => ({ token: name, foreground, fontStyle: STYLES[name] }));
      }),
      colors: {
        ...Object.fromEntries(Object.entries(COLORS).map(([name, token]) => [name, hex(probe, token)])),
        // How much of its colour code that nothing uses keeps: Monaco's own fades it past reading.
        "editorUnnecessaryCode.opacity": "#000000cc",
      },
    });
    probe.remove();
    monaco.editor.setTheme("nexus");
  };
  apply();
  dark.addEventListener("change", apply);
  // A custom accent is written on the root (theme/appearance.ts).
  const accent = new MutationObserver(apply);
  accent.observe(document.documentElement, { attributeFilter: ["style"] });
  return () => {
    dark.removeEventListener("change", apply);
    accent.disconnect();
  };
}
