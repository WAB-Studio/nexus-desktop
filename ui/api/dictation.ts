// Dictation events (RF-06). Types mirror `dictation::Update` in Rust.
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";

export type Dictation =
  | { state: "idle" }
  | { state: "missing"; size_mb: number; model: string }
  | { state: "downloading"; percent: number }
  | { state: "ready" }
  | { state: "cancelled" }
  | { state: "recording" }
  /** The words heard so far, while recording or transcribing: the state stays as it was. */
  | { state: "partial"; text: string }
  | { state: "transcribing" }
  | { state: "text"; text: string }
  | { state: "failed"; error: { code: string; detail: string } };

/** The windows whose field dictates (RF-06): the bar, and Home's ask field in the main window. */
export type DictationWindow = "bar" | "main";

/** With `window`, only what that window dictates (and every download); without it, every window's (Settings). */
export const onDictation = (handler: (dictation: Dictation) => void, window?: DictationWindow) =>
  listen<Dictation>("dictation-changed", (event) => handler(event.payload), window && { target: window });

/** RF-06: Home's ask field took or left the focus; meanwhile Ctrl+Space dictates into it. */
export const dictationField = (focused: boolean) => invoke<void>("dictation_field", { focused }).catch(() => {});

/** The person's "Yes" to downloading a voice model (the bar's, or Settings' choice); its progress arrives as
 * `downloading`. */
export const downloadWhisperModel = (model: string) => invoke<void>("download_whisper_model", { model });
/** RF-06: Esc or × ends this window's voice session (recording or transcribing); a blur never does. */
export const cancelDictation = () => invoke<void>("cancel_dictation");
/** Stops it: ends as `cancelled`, with the last installed model chosen again. */
export const cancelWhisperModel = () => invoke<void>("cancel_whisper_model");

/** RF-58: the GPU pack (Vulkan). Mirrors `dictation::gpu::GpuView` in Rust. */
export interface WhisperGpu {
  /** The GPU's name, `null` when there is nothing to offer. */
  gpu: string | null;
  /** What opting in still downloads. */
  sizeMb: number;
  installed: boolean;
  enabled: boolean;
  /** On and working: dictation runs on the GPU. */
  active: boolean;
  /** Why dictation went back to the CPU this session. */
  failure: string | null;
  /** The model the next dictation uses. */
  model: string;
  downloading: boolean;
}

export type WhisperGpuUpdate =
  | { state: "downloading"; percent: number }
  | { state: "ready" }
  | { state: "cancelled" }
  | { state: "failed"; detail: string; diskFull: boolean };

export const whisperGpu = () => invoke<WhisperGpu>("whisper_gpu");
export const onWhisperGpu = (handler: (update: WhisperGpuUpdate) => void) =>
  listen<WhisperGpuUpdate>("whisper-gpu-changed", (event) => handler(event.payload));
/** The opt-in: downloads the pack and its model, then dictation uses the GPU. */
export const downloadWhisperGpu = () => invoke<void>("download_whisper_gpu");
export const cancelWhisperGpu = () => invoke<void>("cancel_whisper_gpu");
/** Back to the CPU, and the pack deleted. */
export const removeWhisperGpu = () => invoke<void>("remove_whisper_gpu");
