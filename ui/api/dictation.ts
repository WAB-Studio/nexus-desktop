// Dictation events (RF-06). Types mirror `dictation::Update` in Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Dictation =
  | { state: "idle" }
  | { state: "missing"; size_mb: number }
  | { state: "downloading"; percent: number }
  | { state: "ready" }
  | { state: "recording" }
  | { state: "transcribing" }
  | { state: "text"; text: string; screen: boolean }
  | { state: "failed"; error: { code: string; detail: string } };

export const onDictation = (handler: (dictation: Dictation) => void) =>
  listen<Dictation>("dictation-changed", (event) => handler(event.payload));

/** The person's "Yes" to downloading the voice model; its progress arrives as `downloading`. */
export const downloadWhisperModel = () => invoke<void>("download_whisper_model");
