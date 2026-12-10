import type { Card } from "../api/interpret";
import { setAt } from "./pointer";

/** The card after one field changes: the value at `path` and, when a pick gave one, its label. */
export function editCard(card: Card, path: string, value: unknown, label?: string): Card {
  const payload = setAt(card.command.payload, path, value);
  const labels = label === undefined ? card.labels : { ...card.labels, [path]: label };
  const fields = card.fields.map(({ name }) => ({ name, value: payload[name] }));
  return { ...card, command: { ...card.command, payload }, labels, fields };
}
