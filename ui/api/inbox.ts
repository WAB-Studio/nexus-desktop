// HomeFund's Inbox (RF-12, RF-15): Tauri commands and events. Types mirror `list_inbox` and `modules::homefund`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Card } from "./interpret";

export type Kind = "expense" | "income" | "transfer";
export type RecipientKind = "own_account" | "person" | "payee";

export interface Proposal {
  amountCents: number | null;
  currency: string | null;
  kind: Kind | null;
  accountId: string | null;
  accountName: string | null;
  toAccountId: string | null;
  toAccountName: string | null;
  categoryId: string | null;
  categoryPath: string | null;
  date: string | null;
  description: string | null;
}

export interface InboxItem {
  id: string;
  receivedAt: string;
  rawText: string;
  place: string | null;
  extractedNumber: string | null;
  recipientName: string | null;
  proposal: Proposal;
  notDetected: string[];
  alreadyRecorded: boolean;
}

export interface Account {
  id: string;
  name: string;
}

export interface Recipient {
  identifier: string;
  name: string;
  kind: RecipientKind;
  accountId?: string;
}

/** RF-46: an item of Nexus' own (a subscription renewing or getting dearer), kept until dismissed. */
export interface InboxNote {
  kind: string;
  title: string;
  body: string;
}

export const listInbox = () => invoke<InboxItem[]>("inbox_list");
export const listAccounts = () => invoke<Account[]>("inbox_accounts");
/**
 * Sent now, like Enter on a card: an error comes back for Retry (RF-39). `name`: what the row showed, kept for the
 * History.
 */
export const acceptDelivery = (id: string, name: string) => invoke<void>("inbox_accept", { id, labels: { "/id": name } });
export const rejectDelivery = (id: string, name: string) => invoke<void>("inbox_reject", { id, labels: { "/id": name } });
/** Edit: the delivery as an `accept_delivery` card, saved with `confirm`. */
export const deliveryCard = (item: InboxItem) => invoke<Card>("inbox_card", { item });
export const saveRecipient = (recipient: Recipient) => invoke<void>("save_recipient", { recipient });
export const listInboxNotes = () => invoke<InboxNote[]>("inbox_notes");
export const dismissInboxNote = (kind: string) => invoke<void>("dismiss_inbox_note", { kind });

/** A new delivery arrived over Realtime, or it reconnected and something may have been missed. */
export const onInboxChanged = (handler: () => void) => listen("inbox-changed", () => handler());
/** Edit pressed on a notification. */
export const onInboxEdit = (handler: (id: string) => void) =>
  listen<{ id: string }>("inbox-edit", (event) => handler(event.payload.id));
