// The Gmail reader's accounts (RF-14): Tauri commands from `commands/gmail.rs`.
import { invoke } from "@tauri-apps/api/core";

export interface GmailAccount {
  address: string;
  /** Unix ms of the last clean read, null before the first. */
  readMs: number | null;
  /** The last read's error code (`sign_in_required` asks to reconnect), null when it read. */
  error: string | null;
}

export const gmailAccounts = () => invoke<GmailAccount[]>("gmail_accounts");

/** Opens Google's consent page and resolves with the address once it is approved; the same address renews it. */
export const gmailAdd = () => invoke<string>("gmail_add");

export const gmailRemove = (address: string) => invoke<void>("gmail_remove", { address });
