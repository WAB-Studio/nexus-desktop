// A track's color: the roadmap's lines and dots, and on the home the exercises' pastel and ink, the courses' bars and
// the week's ring. Apart from the roadmap so the home page does not pull that lazily loaded page into the main bundle.

import type { Curriculum } from "studyaid-client/api";

/** Track colors by position (tokens.css, one set per theme). */
export const COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--color-track-${n})`);

export const colorAt = (position: number) => COLORS[position % COLORS.length]!;
export const trackColor = (data: Curriculum, track: string) => colorAt(Math.max(0, data.tracks.findIndex((t) => t.id === track)));

/** While the syllabus loads, and a locked unit's line. */
export const TRACK_LOCKED = "var(--color-track-locked)";

/** The track's color mixed by `share` percent into `base` (transparent: a tint; the foreground: readable text). */
export const mix = (color: string, share: number, base = "transparent") => `color-mix(in oklab, ${color} ${share}%, ${base})`;
