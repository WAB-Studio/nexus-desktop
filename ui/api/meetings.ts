// Tauri commands and events for the meetings area. Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { CommandStatus } from "./outbox";

export type MeetingApp = "meet" | "teams" | "zoom" | "slack" | "discord";

export type MeetingPrompt =
  | { kind: "record"; id: string; app: MeetingApp; title: string }
  | { kind: "recover"; id: string; app: MeetingApp; title: string; started_at_ms: number }
  | { kind: "server"; id: string; app: MeetingApp; guess: string };

/** Live captions of one recording (RF-30): the last final lines and the one being heard. */
export type Caption = { id: string; app: MeetingApp; lines: string[]; partial: string };

/** What processing does now, or what it waits for; `failed` waits for `retryMeeting`. */
export type ProcessingStep = "server" | "deepgram_key" | "transcribing" | "summarizing" | "failed";

export type MeetingStage =
  | { kind: "asking" }
  /** `shares_mic`: another meeting records at the same time, on the same mic (RF-29). */
  | { kind: "recording"; started_at_ms: number; shares_mic?: boolean }
  | { kind: "processing"; step: ProcessingStep; ended_at_ms: number | null }
  | { kind: "interrupted"; started_at_ms: number };

/** A meeting followed now (`overview::Current`). */
export type CurrentMeeting = { id: string; app: MeetingApp; title: string; stage: MeetingStage };

/** A processed meeting (`overview::Past`): its manifest, Claude's summary and its Nodex note. */
export type PastMeeting = {
  id: string;
  app: MeetingApp;
  started_at_ms: number;
  ended_at_ms: number | null;
  server: string | null;
  language: string;
  title: string;
  summary: string;
  decisions: { what: string; who: string; review: boolean }[];
  tasks: { who: string; what: string; when: string }[];
  tags: string[];
  note: { title: string; folder: string; status: CommandStatus } | null;
};

export type MeetingAnswer = "record" | "not_now" | "keep" | "discard";

export const meetingPrompts = () => invoke<MeetingPrompt[]>("meeting_prompts");

/** The prompt window as tall as its content; the core caps it and keeps it in its corner. */
export const fitMeetingPrompt = (height: number) => invoke<void>("fit_meeting_prompt", { height });

export const answerMeetingPrompt = (id: string, answer: MeetingAnswer) =>
  invoke<void>("answer_meeting_prompt", { id, answer });

export const answerMeetingServer = (id: string, server: string) =>
  invoke<void>("answer_meeting_server", { id, server });

export const meetingCaptions = () => invoke<Caption[]>("meeting_captions");

export const onCaptionsChanged = (handler: (captions: Caption[]) => void) =>
  listen<Caption[]>("meeting-captions-changed", (event) => handler(event.payload));

export const onMeetingsChanged = (handler: (prompts: MeetingPrompt[]) => void) =>
  listen<MeetingPrompt[]>("meetings-changed", (event) => handler(event.payload));

export const meetingsNow = () => invoke<CurrentMeeting[]>("meetings_now");

export const onMeetingsNowChanged = (handler: (now: CurrentMeeting[]) => void) =>
  listen<CurrentMeeting[]>("meetings-now-changed", (event) => handler(event.payload));

export const meetingsHistory = () => invoke<PastMeeting[]>("meetings_history");

export const meetingTranscript = (id: string) => invoke<string | null>("meeting_transcript", { id });

export const stopMeeting = (id: string) => invoke<void>("stop_meeting", { id });

/** Back to processing after `failed`. */
export const retryMeeting = (id: string) => invoke<void>("retry_meeting", { id });

/** A past meeting, or one stuck in processing, with its recording and transcript; its Nodex note stays. */
export const deleteMeeting = (id: string) => invoke<void>("delete_meeting", { id });

/** RF-30: the Deepgram key; empty removes it. */
export const setDeepgramKey = (key: string) => invoke<void>("set_deepgram_key", { key });
