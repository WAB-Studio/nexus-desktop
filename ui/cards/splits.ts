import type { Card } from "../api/interpret";
import { stillMissing } from "./missing";
import { amountProblem } from "./money";

/**
 * RF-10: the products' cents and the total (`null` when the phrase gave none), when they don't add up; null when
 * they do or there are no products.
 */
export function splitsGap(card: Card): { sum: number; total: number | null } | null {
  const { splits, amountCents } = card.command.payload;
  if (!Array.isArray(splits) || splits.length === 0) return null;
  const sum = splits.reduce((acc: number, split) => acc + (Number(split?.amountCents) || 0), 0);
  const total = typeof amountCents === "number" ? amountCents : null;
  return sum === total ? null : { sum, total };
}

/** Every amount on the card, at any depth, is one the app takes (the field itself says why not). */
function amountsValid(card: Card, node: unknown = card.command.payload): boolean {
  if (Array.isArray(node)) return node.every((item) => amountsValid(card, item));
  if (typeof node !== "object" || node === null) return true;
  return Object.entries(node).every(([key, value]) =>
    card.formats[key]?.kind === "money"
      ? amountProblem(typeof value === "number" ? value : null) === null
      : amountsValid(card, value),
  );
}

/**
 * What Save waits for: a required field still empty, an amount out of range, or products that don't add up to the
 * total. The card says which.
 */
export const canSave = (card: Card) => stillMissing(card).length === 0 && amountsValid(card) && !splitsGap(card);
