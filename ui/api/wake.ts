// "Hey Nexus" (RF-56) and training it on the person's voice (RF-55). Mirrors `wake` in Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type TakeLabel = "pos" | "neg" | "room";

/** What is already in the personal examples store: takes done (to resume) and examples by label. */
export interface TrainingState {
  positive: number;
  negative: number;
  roomSeconds: number;
  examples: { pos: number; neg: number; room: number };
}

export interface Take {
  heard: boolean;
  peakDb: number;
}

export const onWakeWordHeard = (handler: (score: number) => void) =>
  listen<{ score: number }>("wake-word-heard", (event) => handler(event.payload.score));

/** RF-57: the screen captured when the word was heard, as a PNG file kept only in memory. */
export const onWakeScreen = (handler: (png: File) => void) =>
  listen<{ data: string }>("wake-screen", (event) => {
    const bytes = Uint8Array.from(atob(event.payload.data), (c) => c.charCodeAt(0));
    handler(new File([bytes], "screen.png", { type: "image/png" }));
  });

/** The microphone's level while a take records. */
export const onTakeLevel = (handler: (db: number) => void) =>
  listen<{ db: number }>("wake-take-level", (event) => handler(event.payload.db));

export const wakeTrainingState = () => invoke<TrainingState>("wake_training_state");
/** Records until silence (or `maxSeconds`); the take waits for `saveWakeTake`. */
export const recordWakeTake = (label: TakeLabel, maxSeconds?: number) =>
  invoke<Take>("record_wake_take", { label, maxSeconds });
export const saveWakeTake = () => invoke<TrainingState>("save_wake_take");
export const cancelWakeTake = () => invoke<void>("cancel_wake_take");
/** Rust opens the folder picker; `null`: the person cancelled it. */
export const importWakeRecordings = () =>
  invoke<{ pos: number; neg: number; room: number } | null>("import_wake_recordings");
export const trainWakeVerifier = () => invoke<void>("train_wake_verifier");
export const forgetWakeVoice = () => invoke<void>("forget_wake_voice");
