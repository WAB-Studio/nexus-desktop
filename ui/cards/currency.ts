import type { Card } from "../api/interpret";

// The account fields an amount is in, the one it left first (a transfer's amount is in its source's currency).
const ACCOUNTS = ["/fromAccountId", "/accountId", "/toAccountId"];

/**
 * R4-14: the amount's currency (its label, what the phrase said) against what the app would record it in: the
 * payload's `currency`, else the account's. A euro amount on a peso account would be saved as pesos, so Save waits
 * until the person changes the account or types the amount again. Null when they agree or the account's currency
 * isn't known.
 */
export function currencyProblem(card: Card): { amount: string; account: string; sent: string } | null {
  const amount = card.labels["/amountCents"];
  const path = ACCOUNTS.find((path) => typeof card.command.payload[path.slice(1)] === "string");
  const account = path && card.currencies?.[path];
  if (!amount || !account) return null;
  const chosen = card.command.payload.currency;
  const sent = typeof chosen === "string" && chosen ? chosen : account;
  return amount === sent ? null : { amount, account, sent };
}
