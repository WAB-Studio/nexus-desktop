// Tauri commands and events for the meetings area. Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type MeetingApp = "meet" | "teams" | "zoom" | "slack" | "discord";

export type MeetingPrompt =
  | { kind: "record"; id: string; app: MeetingApp; title: string }
  | { kind: "recover"; id: string; app: MeetingApp; title: string; started_at_ms: number };

export type MeetingAnswer = "record" | "not_now" | "keep" | "discard";

export const meetingPrompts = () => invoke<MeetingPrompt[]>("meeting_prompts");

export const answerMeetingPrompt = (id: string, answer: MeetingAnswer) =>
  invoke<void>("answer_meeting_prompt", { id, answer });

export const onMeetingsChanged = (handler: (prompts: MeetingPrompt[]) => void) =>
  listen<MeetingPrompt[]>("meetings-changed", (event) => handler(event.payload));
