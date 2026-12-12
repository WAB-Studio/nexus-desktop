export type Part = "day" | "month" | "year";

const pad = (n: number) => String(n).padStart(2, "0");

/** The UI language's order of day, month and year, and its separator (es: d/m/y, en: m/d/y). */
export function datePattern(locale: string): { order: Part[]; separator: string } {
  const parts = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(
    new Date(2000, 0, 2),
  );
  const order = parts.map((part) => part.type).filter((type): type is Part => ["day", "month", "year"].includes(type));
  return { order, separator: parts.find((part) => part.type === "literal")?.value ?? "/" };
}

/** An ISO day (`2026-12-03`) as the UI language writes it (`03/12/2026` in Spanish). */
export function formatDay(iso: string, locale: string) {
  const [year, month, day] = iso.split("-");
  if (!day) return iso;
  const { order, separator } = datePattern(locale);
  return order.map((part) => ({ day, month, year })[part]).join(separator);
}

/**
 * The ISO day typed in the UI language's order with any separator, short forms too (`5/12/26`: a two-digit year is
 * this century's). `shape`: it isn't three numbers like a date; `missing`: it reads as a date that doesn't exist.
 */
export function parseDay(text: string, locale: string): string | "shape" | "missing" {
  const numbers = text.split(/\D+/).filter(Boolean);
  const { order } = datePattern(locale);
  const value = (part: Part) => numbers[order.indexOf(part)] ?? "";
  const [day, month, year] = [Number(value("day")), Number(value("month")), value("year")];
  if (numbers.length !== 3 || !/^(\d{2}|\d{4})$/.test(year) || value("day").length > 2 || value("month").length > 2) {
    return "shape";
  }
  const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
  const date = new Date(Date.UTC(fullYear, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "missing";
  return isoOf(date.getUTCFullYear(), month - 1, day);
}

/** The ISO day, or null while the text isn't one. */
export const isoDay = (text: string, locale: string) => {
  const day = parseDay(text, locale);
  return day === "shape" || day === "missing" ? null : day;
};

/** `2026-12-03` from a year, a 0-based month and a day. */
export const isoOf = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

/** `15:40` typed as `15:40`, `15.40`, `1540` or `9:05`; null while it isn't a time of day. */
export function parseTime(text: string): string | null {
  const match = /^\s*(\d{1,2})\s*[:.h]?\s*(\d{2})\s*$/.exec(text);
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  return hours < 24 && minutes < 60 ? `${pad(hours)}:${pad(minutes)}` : null;
}

/** A moment's local day and time of day: `["2026-12-11", "15:40"]`. */
export function splitMoment(ms: number): [string, string] {
  const at = new Date(ms);
  return [isoOf(at.getFullYear(), at.getMonth(), at.getDate()), `${pad(at.getHours())}:${pad(at.getMinutes())}`];
}

/** Unix ms of a local day and time of day. */
export const joinMoment = (day: string, time: string) => new Date(`${day}T${time}`).getTime();
