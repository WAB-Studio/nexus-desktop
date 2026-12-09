// Every window follows the language and the accent chosen in Settings (RF-40). The accent overrides the
// `--color-accent` token; T22 makes the default follow the real Windows accent.
import i18n from "../i18n";
import { appearance, onAppearanceChanged, type Appearance } from "../api/settings";

function apply({ language, accent }: Appearance) {
  i18n.changeLanguage(language);
  document.documentElement.lang = language;
  const style = document.documentElement.style;
  if (accent) {
    style.setProperty("--color-accent", accent);
    style.setProperty("--color-on-accent", readableOn(accent));
  } else {
    style.removeProperty("--color-accent");
    style.removeProperty("--color-on-accent");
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

export function followAppearance() {
  appearance().then(apply, () => {});
  onAppearanceChanged(apply);
}
