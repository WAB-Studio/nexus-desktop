// The Gmail reader's account (RF-14): Tauri commands from `commands/gmail.rs`.
import { invoke } from "@tauri-apps/api/core";

/** The connected address, or null. */
export const gmailStatus = () => invoke<string | null>("gmail_status");

/** Opens Google's consent page and resolves with the address once it is approved. */
export const gmailConnect = () => invoke<string>("gmail_connect");

export const gmailDisconnect = () => invoke<void>("gmail_disconnect");
