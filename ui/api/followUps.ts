// RF-45: the meetings' follow-ups in the Inbox. Types mirror `modules::meetings::follow_ups`.
import { invoke } from "@tauri-apps/api/core";
import type { Card } from "./interpret";

export type FollowUpKind = "note" | "payment" | "reminder";

export interface FollowUp {
  id: string;
  meetingId: string;
  meetingTitle: string;
  kind: FollowUpKind;
  statement: string;
  /** `YYYY-MM-DD`. */
  dueDate: string | null;
  amountCents: number;
}

export const listFollowUps = () => invoke<FollowUp[]>("follow_ups_list");
/** A note's or a payment's card: sent with `confirm`, then settled. */
export const followUpCard = (id: string) => invoke<Card>("follow_up_card", { id });
/** After its card was sent, or Reject; a reminder is accepted with its date. */
export const settleFollowUp = (id: string, accepted: boolean, dueDate?: string | null) =>
  invoke<void>("follow_up_settle", { id, accepted, dueDate: dueDate ?? null });
