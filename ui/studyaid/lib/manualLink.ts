// A link to the manual followed from an exercise carries it (`?exercise=<id>`): the manual then counts its reading time
// as the exercise's. The manual opened from the menu or the roadmap carries none and counts nothing:
// that reading belongs to no exercise.

/** `href` with the exercise when it goes to the manual; any other link as it is. */
export function manualLink(href: string, exerciseId: string | null): string {
  if (!exerciseId || !href.startsWith("/manual/")) return href;
  const cut = href.indexOf("#");
  const [path, hash] = cut < 0 ? [href, ""] : [href.slice(0, cut), href.slice(cut)];
  return `${path}${path.includes("?") ? "&" : "?"}exercise=${encodeURIComponent(exerciseId)}${hash}`;
}
