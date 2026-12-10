import { useEffect, useState } from "react";
import { budgetWarning, type BudgetWarning, type Card } from "../api/interpret";

/** RF-44: asked again as the card changes; the core caches the budgets for the bar session, so it stays fast. */
export function useBudgetWarning(card: Card): BudgetWarning | null {
  const [warning, setWarning] = useState<BudgetWarning | null>(null);
  const { command, labels } = card;
  const isExpense = command.module === "homefund" && command.action === "expense";
  const key = isExpense ? JSON.stringify([command.payload, labels]) : "";
  useEffect(() => {
    if (!key) return setWarning(null);
    let current = true;
    budgetWarning({ command, labels })
      .then((found) => current && setWarning(found))
      .catch(() => current && setWarning(null));
    return () => {
      current = false;
    };
  }, [key]);
  return warning;
}
