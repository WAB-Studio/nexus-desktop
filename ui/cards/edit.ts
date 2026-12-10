import type { Card } from "../api/interpret";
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
