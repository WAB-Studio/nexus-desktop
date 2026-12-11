// How a saved command reads on screen: in the History and today's timeline (RF-09).
import type { TFunction } from "i18next";
import type { Labels } from "../api/interpret";
import type { HistoryEntry } from "../api/outbox";
import { formatMoney } from "../cards/money";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T/;
// A text past this many characters shows cut; one of several lines (a note's body) not at all (R4-17).
const LONG = 80;
// The fields a row shows, in order, where the payload's own order or extra fields don't read well.
const FIELDS: Record<string, string[]> = {
  "timelog.log_block": ["kind", "title", "durationSeconds", "start"],
};

/** "HomeFund · Expense": the app and what it did. */
export const actionName = ({ command }: HistoryEntry, t: TFunction) =>
  `${t(`${command.module}.name`, { defaultValue: command.module })} · ${t(
    `${command.module}.actions.${command.action}`,
    { defaultValue: command.action },
  )}`;

/** The chip's tone for a command's status. */
export const statusTone = { sent: "ok", pending: "wait", failed: "fail" } as const;

/**
 * The payload's plain values as its card showed them, in schema order, on one line: names, amounts with currency,
 * kinds and days in the person's words, durations, a yes/no flag by its field's name, short texts; an id with no
 * name to show and a body of several lines are left out.
 */
export const summary = ({ command, labels }: HistoryEntry, locale: string, t: TFunction) =>
  (FIELDS[`${command.module}.${command.action}`] ?? Object.keys(command.payload))
    .map((key) => describe(command.module, key, command.payload[key], labels ?? {}, locale, t))
    .filter(Boolean)
    .join(" · ");

function describe(module: string, key: string, value: unknown, labels: Labels, locale: string, t: TFunction) {
  const label = labels[`/${key}`];
  // Amounts travel as cents; their label is the currency, else the total's.
  if (typeof value === "number" && (key.endsWith("Cents") || /^[A-Z]{3}$/.test(label ?? ""))) {
    return formatMoney(value, label ?? labels["/amountCents"], locale);
  }
  if (label) return label;
  if (value === true) return t(`${module}.fields.${key}`, { defaultValue: key });
  if (typeof value === "number" && key.endsWith("Seconds")) return duration(value, locale);
  if (key === "kind" && typeof value === "string") {
    return t([`${module}.kinds.${value}`, `${module}.actions.${value}`], { defaultValue: value });
  }
  if (typeof value === "string" && DAY.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return shortDate(new Date(year, month - 1, day), locale);
  }
  if (typeof value === "string" && INSTANT.test(value) && !isNaN(Date.parse(value))) {
    return shortDate(new Date(value), locale);
  }
  if (typeof value === "string" && value.includes("\n")) return "";
  if (typeof value === "string" && value.length > LONG) return `${value.slice(0, LONG).trimEnd()}…`;
  if (typeof value === "number" || (typeof value === "string" && !UUID.test(value))) return String(value);
  return "";
}

/** "9 dic", with the year only when it isn't this one. */
function shortDate(date: Date, locale: string) {
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year }).format(date);
}

/** "1 min 25 s", "2 h 5 min", "40 s": the two largest units. */
export function duration(seconds: number, locale: string) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  const parts: [number, string][] = h
    ? [[h, "hour"], [m, "minute"]]
    : m
      ? [[m, "minute"], [s, "second"]]
      : [[s, "second"]];
  return parts
    .filter(([n], i) => i === 0 || n > 0)
    .map(([n, unit]) => new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(n))
    .join(" ");
}
