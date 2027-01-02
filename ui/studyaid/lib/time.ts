// Dates and times as the student reads them, in their language.

import i18n from "../i18n";

/** "3 min ago", "2 hr ago", or the date, in the interface's language. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.round((now - Date.parse(iso)) / 1000);
  const ago = new Intl.RelativeTimeFormat(i18n.language, { style: "short", numeric: "always" });
  if (s < 60) return ago.format(-Math.max(s, 0), "second");
  if (s < 3600) return ago.format(-Math.round(s / 60), "minute");
  if (s < 86_400) return ago.format(-Math.round(s / 3600), "hour");
  return new Date(iso).toLocaleDateString(i18n.language);
}

/** "42s", "4m 12s", "1h 03m". */
export function elapsed(fromIso: string, to: number): string {
  const s = Math.max(0, Math.floor((to - Date.parse(fromIso)) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

/** "42m", "1h 05m". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** "0:42", "1:05": how long something takes, or how far into it one is. */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** "04:59": what is left of a break. */
export const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** A YYYY-MM-DD day as a local date. */
export const localDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

export const dayName = (day: string) => localDate(day).toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "short" });

export const shortDate = (day: string) => localDate(day).toLocaleDateString(i18n.language, { day: "numeric", month: "short" });

/** "yesterday", "tomorrow", "Monday" or "15 Dec": a day by how near it is. */
export function nearDay(day: string): string {
  const date = localDate(day);
  const days = Math.round((date.getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  if (Math.abs(days) < 2) return new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto" }).format(days, "day");
  return Math.abs(days) < 7 ? date.toLocaleDateString(i18n.language, { weekday: "long" }) : shortDate(day);
}

/** "22:40" today; another day, with it: "Monday 22:40", "15 Dec 22:40". `at`: Unix ms. */
export function momentOf(at: number): string {
  const time = new Date(at).toLocaleTimeString(i18n.language, { hour: "numeric", minute: "2-digit" });
  const away = Math.abs(new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000;
  if (away < 0.5) return time;
  const day = new Date(at).toLocaleDateString(i18n.language, away < 6.5 ? { weekday: "long" } : { day: "numeric", month: "short" });
  return `${day} ${time}`;
}
