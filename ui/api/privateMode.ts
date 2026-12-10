// Private mode (RF-44). Types mirror `core::private_mode` in Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type PrivateLength = "half_hour" | "hour" | "until_off";

export interface PrivateStatus {
  on: boolean;
  /** Unix ms when it ends by itself; `null` while on until turned off. */
  untilMs: number | null;
}

/** Rejects with `{ code: "recording" }` while a meeting records and `stopRecording` is not given. */
export const setPrivateMode = (length: PrivateLength, stopRecording?: boolean) =>
  invoke<PrivateStatus>("set_private_mode", { length, stopRecording });

export const endPrivateMode = () => invoke<void>("end_private_mode");

export const privateModeStatus = () => invoke<PrivateStatus>("private_mode");

export const onPrivateModeChanged = (handler: (status: PrivateStatus) => void) =>
  listen<PrivateStatus>("private-mode-changed", (event) => handler(event.payload));

/** The tray or the shortcut found a meeting recording: the window asks before turning it on. */
export const onPrivateModeAsk = (handler: (length: PrivateLength) => void) =>
  listen<PrivateLength>("private-mode-ask", (event) => handler(event.payload));
