// Dictation events (RF-06). Types mirror `dictation::Update` in Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Dictation =
  | { state: "idle" }
  | { state: "missing"; size_mb: number }
  | { state: "downloading"; percent: number }
  | { state: "ready" }
  | { state: "cancelled" }
  | { state: "recording" }
  | { state: "transcribing" }
  | { state: "text"; text: string }
  | { state: "failed"; error: { code: string; detail: string } };

export const onDictation = (handler: (dictation: Dictation) => void) =>
  listen<Dictation>("dictation-changed", (event) => handler(event.payload));

/** The person's "Yes" to downloading the voice model; its progress arrives as `downloading`. */
export const downloadWhisperModel = () => invoke<void>("download_whisper_model");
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
  | { state: "failed"; detail: string };

export const whisperGpu = () => invoke<WhisperGpu>("whisper_gpu");
export const onWhisperGpu = (handler: (update: WhisperGpuUpdate) => void) =>
  listen<WhisperGpuUpdate>("whisper-gpu-changed", (event) => handler(event.payload));
/** The opt-in: downloads the pack and its model, then dictation uses the GPU. */
export const downloadWhisperGpu = () => invoke<void>("download_whisper_gpu");
export const cancelWhisperGpu = () => invoke<void>("cancel_whisper_gpu");
/** Back to the CPU, and the pack deleted. */
export const removeWhisperGpu = () => invoke<void>("remove_whisper_gpu");
