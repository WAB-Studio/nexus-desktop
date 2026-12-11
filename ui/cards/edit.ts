import type { Card, Draft } from "../api/interpret";
import { getAt, setAt } from "./pointer";

/**
 * A field's change: `label`, what the card shows for the new value when it isn't the value itself; `currency`, a
 * picked account's (R4-14).
 */
export type Edit = (path: string, value: unknown, label?: string, currency?: string) => void;

/**
 * The card after one field changes: the value at `path` and, when a pick gave them, its label and its account's
 * currency. Claude's notes on that field, inside it or on what holds it were about the old value: they go, so no
 * note contradicts what the card shows. The same value again (a list confirming the id it had) keeps them.
 */
export function editCard(card: Card, path: string, value: unknown, label?: string, currency?: string): Card {
  const changed = getAt(card.command.payload, path) !== value;
  const payload = setAt(card.command.payload, path, value);
  const labels = label === undefined ? card.labels : { ...card.labels, [path]: label };
  const currencies =
    currency !== undefined
      ? { ...card.currencies, [path]: currency }
      : changed
        ? without(card.currencies, path)
        : card.currencies;
  const fields = card.fields.map(({ name }) => ({ name, value: payload[name] }));
  const related = (note: string) =>
    note === path || note.startsWith(`${path}/`) || path.startsWith(`${note}/`) || (isTotal(path) && isTotal(note));
  const notes =
    card.notes && changed ? Object.fromEntries(Object.entries(card.notes).filter(([note]) => !related(note))) : card.notes;
  return { ...card, command: { ...card.command, payload }, labels, notes, currencies, fields };
}

function without(labels: Card["currencies"], path: string) {
  return labels && Object.fromEntries(Object.entries(labels).filter(([key]) => key !== path));
}

// The total and the products are checked together (RF-10): a note on one is about the other too.
const isTotal = (path: string) => /^\/(amountCents|splits(\/\d+(\/amountCents)?)?)$/.test(path);

/**
 * R4-08: the card as it is now, with what the phrase gave back in every id a list that couldn't load emptied (an
 * account matched from "en efectivo"), for Claude to match again once the app answers. The person's own changes stay.
 */
export function withGuesses(card: Card, arrived: Card): Draft {
  const picked = (key: string) => card.formats[key]?.kind === "options";
  const fill = (now: unknown, before: unknown): unknown => {
    if (Array.isArray(now) && Array.isArray(before)) return now.map((item, i) => fill(item, before[i]));
    if (!isObject(now) || !isObject(before)) return now;
    const merged = { ...now };
    for (const [key, value] of Object.entries(before)) {
      const empty = merged[key] === undefined || merged[key] === null || merged[key] === "";
      merged[key] = empty ? (picked(key) ? value : merged[key]) : fill(merged[key], value);
    }
    return merged;
  };
  const payload = fill(card.command.payload, arrived.command.payload) as Record<string, unknown>;
  return { command: { ...card.command, payload }, labels: { ...arrived.labels, ...card.labels } };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
