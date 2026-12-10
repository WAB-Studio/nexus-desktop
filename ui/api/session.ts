// The single sign-in (RNF-05, Session): Tauri commands from `commands/session.rs`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Mirrors `SessionStatus` in `adapters/supabase/auth.rs`. */
export interface SessionStatus {
  signedIn: boolean;
  email: string | null;
}

/** Emails a one-time code; only addresses the apps already allow get one. */
export const sendLoginCode = (email: string) => invoke<void>("send_login_code", { email });
export const login = (email: string, code: string) => invoke<SessionStatus>("login", { email, code });
export const logout = () => invoke<void>("logout");
export const sessionStatus = () => invoke<SessionStatus>("session_status");

/** RNF-05: `true` on sign-in, `false` on sign-out (`main_window::SESSION_CHANGED`). */
export const onSessionChanged = (handler: (signedIn: boolean) => void) =>
  listen<boolean>("session-changed", (event) => handler(event.payload));
