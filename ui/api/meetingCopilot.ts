// The meeting copilot (`commands/meeting_copilot.rs`, RF-44). Types mirror `copilot::board`.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type Speaker = "others" | "me";

/** A turn (one voice until another speaks or it pauses; the last one may grow, same `seq`); `at_ms` in recorded time;
 * `voice`: which of the others (from 0), when Deepgram tells; `question`: someone asked me something in it. */
export type LiveLine = { seq: number; at_ms: number; speaker: Speaker; voice: number | null; text: string; question: boolean };

/** What a channel is saying now; empty `text`: nothing. */
export type LivePartial = { speaker: Speaker; voice: number | null; at_ms: number; text: string };

/** Claude's answer: suggested for `line`'s question, or to my own (`line` null); `text` so far until `done`. */
export type LiveAnswer = { id: number; line: number | null; question: string; text: string; done: boolean; failed: boolean };

/** One live meeting's view; `slot` picks its chime. */
export type Live = { meeting: string; slot: number; lines: LiveLine[]; partials: LivePartial[]; answers: LiveAnswer[] };

export type LiveChange =
  | { kind: "line"; line: LiveLine }
  | { kind: "partial"; partial: LivePartial }
  | { kind: "question"; seq: number; slot: number; chime: boolean }
  | { kind: "answer"; answer: LiveAnswer };

export type LiveEvent = { meeting: string; change: LiveChange };

/** `null` once the meeting no longer records. */
export const meetingLive = (id: string) => invoke<Live | null>("meeting_live", { id });

/** The answer's id; it streams in `onLiveChanged`. */
export const askMeeting = (id: string, question: string) => invoke<number>("ask_meeting", { id, question });

export const onLiveChanged = (handler: (event: LiveEvent) => void) =>
  listen<LiveEvent>("meeting-live", (event) => handler(event.payload));
