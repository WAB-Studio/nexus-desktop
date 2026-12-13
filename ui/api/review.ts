// RF-61: the Inbox reviewed by talking to Claude. Types mirror `modules::homefund::review` in Rust.
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./invoke";

export interface ReviewItem {
  n: number;
  deliveryId: string;
  decision: "accept" | "reject" | "debt_payment";
  show: { kind: string; amount: string; account: string; category: string; person: string; description: string; when: string; place: string };
  why: string;
  /** Claude's question when unsure; empty when not. */
  doubt: string;
}

export interface ReviewOutcome {
  n: number;
  saved: boolean;
  warnings: string[];
  error?: string;
}

export interface ReviewMessage {
  role: "user" | "claude" | "nexus";
  text: string;
  batch?: ReviewItem[];
  results?: ReviewOutcome[];
}

export interface ReviewView {
  messages: ReviewMessage[];
  /** Items of the batch waiting for a yes. */
  pending: number;
  done: number;
  total: number;
}

/** `onText`: Claude's reply as it is written. */
export type OnText = (piece: string) => void;

/** Opens the review, or resumes the one of this session. */
export const openReview = (onText: OnText) => invoke<ReviewView>("review_open", { onText: new Channel(onText) });
export const sendReview = (text: string, onText: OnText) =>
  invoke<ReviewView>("review_send", { text, onText: new Channel(onText) });
/** Save the whole batch shown, as it is. */
export const applyReview = (onText: OnText) => invoke<ReviewView>("review_apply", { onText: new Channel(onText) });
