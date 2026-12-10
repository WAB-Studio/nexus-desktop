// Dictation events (RF-06). Types mirror `dictation::Update` in Rust.
import { listen } from "@tauri-apps/api/event";

export type Dictation =
  | { state: "idle" }
  | { state: "downloading"; percent: number }
  | { state: "ready" }
  | { state: "recording" }
  | { state: "transcribing" }
  | { state: "text"; text: string }
  | { state: "failed"; error: { code: string; detail: string } };

export const onDictation = (handler: (dictation: Dictation) => void) =>
  listen<Dictation>("dictation-changed", (event) => handler(event.payload));
