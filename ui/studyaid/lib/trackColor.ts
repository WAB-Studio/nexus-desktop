// A track's color: the roadmap's lines and dots, and on the home the exercises' pastel and ink, the courses' bars and
// the week's ring. Apart from the roadmap so the home page does not pull that lazily loaded page into the main bundle.

import type { Curriculum } from "studyaid-client/api";

/** Track colors by position (tokens.css, one set per theme). */
export const COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--color-track-${n})`);

export const colorAt = (position: number) => COLORS[position % COLORS.length]!;

/** Each track's color: its place's, but those in focus, which are seen side by side, share none while there are enough. The
 * first ones always have theirs; one past the palette whose color is taken gets the last that is free, or that of one
 * far from it. */
export function trackColors({ tracks }: Curriculum, inFocus: string[]): Map<string, string> {
  const colors = new Map(tracks.map(({ id }, place) => [id, colorAt(place)]));
  const taken = new Set<string>();
  for (const [n, { id }] of tracks.filter(({ id }) => inFocus.includes(id)).entries()) {
    const own = colors.get(id)!;
    const color = taken.has(own) ? (COLORS.findLast((each) => !taken.has(each)) ?? [...taken][(n + 2) % COLORS.length]!) : own;
    colors.set(id, color);
    taken.add(color);
  }
  return colors;
}

/** While the syllabus loads, and a locked unit's line. */
export const TRACK_LOCKED = "var(--color-track-locked)";

/** The track's color mixed by `share` percent into `base` (transparent: a tint; the foreground: readable text). */
export const mix = (color: string, share: number, base = "transparent") => `color-mix(in oklab, ${color} ${share}%, ${base})`;
