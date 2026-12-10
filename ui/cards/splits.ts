import { useState } from "react";
import type { Card } from "../api/interpret";

/** RF-10: the products' cents and the total, when they don't add up; null when they do or there are none. */
export function splitsGap(card: Card): { sum: number; total: number } | null {
  const { splits, amountCents: total } = card.command.payload;
  if (!Array.isArray(splits) || typeof total !== "number") return null;
  const sum = splits.reduce((acc: number, split) => acc + (Number(split?.amountCents) || 0), 0);
  return sum === total ? null : { sum, total };
}

/**
 * Products that don't add up to the total stop the first Enter (the card says so); a second Enter on the same
 * amounts is the person confirming them.
 */
export function useSplitsGuard() {
  const [confirmed, setConfirmed] = useState<string | null>(null);
  return (card: Card, save: () => void) => {
    const gap = splitsGap(card);
    const key = gap && `${card.command.id}:${gap.sum}:${gap.total}`;
    if (key && confirmed !== key) return setConfirmed(key);
    save();
  };
}
