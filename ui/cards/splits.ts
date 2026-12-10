import { useState } from "react";
import type { Card } from "../api/interpret";
import { stillMissing } from "./missing";

/** RF-10: the products' cents and the total, when they don't add up; null when they do or there are none. */
export function splitsGap(card: Card): { sum: number; total: number } | null {
  const { splits, amountCents: total } = card.command.payload;
  if (!Array.isArray(splits) || typeof total !== "number") return null;
  const sum = splits.reduce((acc: number, split) => acc + (Number(split?.amountCents) || 0), 0);
  return sum === total ? null : { sum, total };
}

/**
 * What Save waits for. A required field still empty stops it (the card says which). Products that don't add up to
 * the total stop the first Enter (the card says so); a second Enter on the same amounts is the person confirming
 * them.
 */
export function useSplitsGuard() {
  const [confirmed, setConfirmed] = useState<string | null>(null);
  return (card: Card, save: () => void) => {
    if (stillMissing(card).length > 0) return;
    const gap = splitsGap(card);
    const key = gap && `${card.command.id}:${gap.sum}:${gap.total}`;
    if (key && confirmed !== key) return setConfirmed(key);
    save();
  };
}
