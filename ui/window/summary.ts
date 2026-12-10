// How a saved command reads on screen: in the History and today's timeline (RF-09).
import type { TFunction } from "i18next";
import type { Labels } from "../api/interpret";
import type { HistoryEntry } from "../api/outbox";
import { formatMoney } from "../cards/money";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// A text past this many characters shows cut; one of several lines (a note's body) not at all (R4-17).
const LONG = 80;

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
 * days in the person's format, a yes/no flag by its field's name, short texts; an id with no name to show and a body
 * of several lines are left out.
 */
export const summary = ({ command, labels }: HistoryEntry, locale: string, t: TFunction) =>
  Object.entries(command.payload)
    .map(([key, value]) => describe(command.module, key, value, labels ?? {}, locale, t))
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
  if (typeof value === "string" && DAY.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(year, month - 1, day));
  }
  if (typeof value === "string" && value.includes("\n")) return "";
  if (typeof value === "string" && value.length > LONG) return `${value.slice(0, LONG).trimEnd()}…`;
  if (typeof value === "number" || (typeof value === "string" && !UUID.test(value))) return String(value);
  return "";
}
