import type { Card, Draft } from "../api/interpret";
import { setAt } from "./pointer";

/**
 * The card after one field changes: the value at `path` and, when a pick gave one, its label. Claude's notes on that
 * field, inside it or on what holds it were about the old value: they go, so no note contradicts what the card shows.
 */
export function editCard(card: Card, path: string, value: unknown, label?: string): Card {
  const payload = setAt(card.command.payload, path, value);
  const labels = label === undefined ? card.labels : { ...card.labels, [path]: label };
  const fields = card.fields.map(({ name }) => ({ name, value: payload[name] }));
  const related = (note: string) =>
    note === path || note.startsWith(`${path}/`) || path.startsWith(`${note}/`) || (isTotal(path) && isTotal(note));
  const notes = card.notes && Object.fromEntries(Object.entries(card.notes).filter(([note]) => !related(note)));
  return { ...card, command: { ...card.command, payload }, labels, notes, fields };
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
