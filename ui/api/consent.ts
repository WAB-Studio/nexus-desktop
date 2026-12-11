// RF-64: the first-run privacy screen. Types mirror `commands/consent.rs`.
import { invoke } from "@tauri-apps/api/core";

export interface ConsentStatus {
  accepted: boolean;
  /** The policy version the screen shows; Accept sends it back. */
  version: number;
}

export const consentStatus = () => invoke<ConsentStatus>("consent");
export const acceptTerms = (version: number) => invoke<void>("accept_terms", { version });
export const quit = () => invoke<void>("quit");
