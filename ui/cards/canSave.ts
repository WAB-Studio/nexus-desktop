import type { Card } from "../api/interpret";
import { currencyProblem } from "./currency";
import { stillMissing } from "./missing";
import { amountProblem } from "./money";
import { splitsGap } from "./splits";

/**
 * Every amount and picked id on the card, at any depth, is one the app takes: an amount in range, an id from the
 * app's list (one that couldn't be checked is left empty). The field itself says why not.
 */
function valuesValid(card: Card, node: unknown = card.command.payload): boolean {
  if (Array.isArray(node)) return node.every((item) => valuesValid(card, item));
  if (typeof node !== "object" || node === null) return true;
  return Object.entries(node).every(([key, value]) => {
    const kind = card.formats[key]?.kind;
    if (kind === "money") return amountProblem(typeof value === "number" ? value : null) === null;
    if (kind === "options") return typeof value === "string" && value !== "";
    return valuesValid(card, value);
  });
}

/**
 * What Save waits for: a required field still empty, an amount out of range or in another currency than its
 * account's, an id not picked from the app's list, or products that don't add up to the total. The card says which.
 */
export const canSave = (card: Card) =>
  stillMissing(card).length === 0 && valuesValid(card) && !splitsGap(card) && !currencyProblem(card);
