// Every window follows the language and the accent (RF-40, RNF-13): a custom accent overrides `--color-accent`;
// otherwise the Windows accent fills the per-theme `--windows-accent-*` that tokens.css reads.
import i18n from "../i18n";
import { appearance, onAppearanceChanged, type Appearance } from "../api/settings";

const THEMES = ["light", "dark"] as const;

function apply({ language, accent, windowsAccent, backdrop }: Appearance, hasBackdrop: boolean) {
  i18n.changeLanguage(language);
  const root = document.documentElement;
  root.lang = language;
  root.toggleAttribute("data-backdrop", hasBackdrop && backdrop);
  setColor("--color-accent", accent);
  for (const theme of THEMES) setColor(`--windows-accent-${theme}`, windowsAccent?.[theme] ?? null);
}

/** Sets `name` and the text token that reads on it (`--color-on-accent`, `--windows-on-accent-light`…). */
function setColor(name: string, hex: string | null) {
  const style = document.documentElement.style;
  const on = name.replace("accent", "on-accent");
  if (hex) {
    style.setProperty(name, hex);
    style.setProperty(on, readableOn(hex));
  } else {
    style.removeProperty(name);
    style.removeProperty(on);
  }
}

/** The text token that reads better on `#rrggbb` (relative luminance, WCAG). */
function readableOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179
    ? "var(--color-on-light-accent)"
    : "var(--color-on-dark-accent)";
}

/** `hasBackdrop`: this window is one the core gives Mica or Acrylic, so its page lets it show through. */
export function followAppearance(hasBackdrop = false) {
  const follow = (current: Appearance) => apply(current, hasBackdrop);
  appearance().then(follow, () => {});
  onAppearanceChanged(follow);
}
