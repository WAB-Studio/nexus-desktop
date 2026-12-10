// Tauri commands and events for the meetings area. Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type MeetingApp = "meet" | "teams" | "zoom" | "slack" | "discord";

export type MeetingPrompt =
  | { kind: "record"; id: string; app: MeetingApp; title: string }
  | { kind: "recover"; id: string; app: MeetingApp; title: string; started_at_ms: number }
  | { kind: "server"; id: string; app: MeetingApp; guess: string };

/** Live captions of one recording (RF-30): the last final lines and the one being heard. */
export type Caption = { id: string; app: MeetingApp; lines: string[]; partial: string };

export type MeetingAnswer = "record" | "not_now" | "keep" | "discard";

export const meetingPrompts = () => invoke<MeetingPrompt[]>("meeting_prompts");

export const answerMeetingPrompt = (id: string, answer: MeetingAnswer) =>
  invoke<void>("answer_meeting_prompt", { id, answer });

export const answerMeetingServer = (id: string, server: string) =>
  invoke<void>("answer_meeting_server", { id, server });

export const meetingCaptions = () => invoke<Caption[]>("meeting_captions");

export const onCaptionsChanged = (handler: (captions: Caption[]) => void) =>
  listen<Caption[]>("meeting-captions-changed", (event) => handler(event.payload));

export const onMeetingsChanged = (handler: (prompts: MeetingPrompt[]) => void) =>
  listen<MeetingPrompt[]>("meetings-changed", (event) => handler(event.payload));

/** RF-30: the Deepgram key; empty removes it. */
export const setDeepgramKey = (key: string) => invoke<void>("set_deepgram_key", { key });
