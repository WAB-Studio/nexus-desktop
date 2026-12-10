import type { Card } from "../api/interpret";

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
