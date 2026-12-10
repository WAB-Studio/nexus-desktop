// How a delivery reads on screen: in the Inbox, the home's preview and today's timeline.
import type { TFunction } from "i18next";
import type { InboxItem } from "../api/inbox";
import { formatMoney } from "../cards/money";

// A field HomeFund leaves out reads as empty.
export const proposalOf = (item: InboxItem): Partial<InboxItem["proposal"]> => item.proposal ?? {};

// An unknown currency code shows the amount alone instead of throwing.
export function amountOf(item: InboxItem, locale: string) {
  const { amountCents, currency } = proposalOf(item);
  return typeof amountCents === "number" ? formatMoney(amountCents, currency ?? undefined, locale) : null;
}

/** What it was: its description, else its account, else the start of the bank's message. */
export function deliveryTitle(item: InboxItem) {
  const { description, accountName } = proposalOf(item);
  return description || accountName || item.rawText.slice(0, 80);
}

/** "45.900 COP · Market": the amount and what it was; the History keeps it as the delivery's name. */
export function deliveryName(item: InboxItem, locale: string) {
  return [amountOf(item, locale), deliveryTitle(item)].filter(Boolean).join(" · ");
}

/** Its kind, account and category on one line: "Expense · Credit card · Market". */
export function deliveryMeta(item: InboxItem, t: TFunction) {
  const proposal = proposalOf(item);
  const account = [proposal.accountName, proposal.toAccountName].filter(Boolean).join(" → ");
  return [proposal.kind && t(`inbox.kinds.${proposal.kind}`), account, proposal.categoryPath]
    .filter(Boolean)
    .join(" · ");
}

/** `14:10`: the local time it arrived, `null` if it didn't arrive today. */
export function arrivedToday(item: InboxItem): Date | null {
  const at = new Date(item.receivedAt);
  return isToday(at.getTime()) ? at : null;
}

export const isToday = (ms: number) => new Date(ms).toDateString() === new Date().toDateString();

/** `13:42`, 24 h, as every moment on its own is written (R6-13). */
export function hourMinute(ms: number) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
