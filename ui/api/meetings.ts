// Tauri commands and events for the meetings area. Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { CommandStatus } from "./outbox";

/** `other`: any app recorded by hand from the view. */
export type MeetingApp = "meet" | "teams" | "zoom" | "slack" | "discord" | "other";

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
  | { kind: "recording"; started_at_ms: number; shares_mic?: boolean; paused?: boolean }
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
  /** Who each voice is (`speaker N`, `me`), as named in "Who is who". */
  names: Record<string, string>;
};

/** A window whose app's audio can be recorded (`start::Source`). */
export type Source = { process_id: number; name: string; title: string };

export type Microphone = { id: string; name: string; default: boolean };

/** One ~100 ms reading of a meter, in dBFS (`meter::Level`). */
export type Level = { channel: "app" | "mic"; rms: number; peak: number };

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

export const meetingSources = () => invoke<Source[]>("meeting_sources");

export const meetingMicrophones = () => invoke<Microphone[]>("meeting_microphones");

/** RF-27: recording from the view's Start; `mic` and `language` `null` are the defaults. */
export const startMeeting = (source: Source, mic: string | null, language: string | null) =>
  invoke<string>("start_meeting", { source, mic, language });

export const pauseMeeting = (id: string, paused: boolean) => invoke<void>("pause_meeting", { id, paused });

/** The meters measure this app and mic until `stopMeetingMeter` (nothing is recorded). */
export const meetingMeter = (processId: number | null, mic: string | null) =>
  invoke<void>("meeting_meter", { processId, mic });

export const stopMeetingMeter = () => invoke<void>("stop_meeting_meter");

export const onLevel = (handler: (level: Level) => void) =>
  listen<Level>("meeting-level", (event) => handler(event.payload));

export const renameMeeting = (id: string, title: string) => invoke<void>("rename_meeting", { id, title });

/** Labels are nested #tags without `#` (`project/subproject`). */
export const setMeetingTags = (id: string, tags: string[]) => invoke<void>("set_meeting_tags", { id, tags });

export const setMeetingNames = (id: string, names: Record<string, string>) =>
  invoke<void>("set_meeting_names", { id, names });

export const deleteMeetingAudio = (id: string) => invoke<void>("delete_meeting_audio", { id });

export const deleteMeetingTranscript = (id: string) => invoke<void>("delete_meeting_transcript", { id });

/** Both channels as one WAV; empty when there is no audio. */
export const meetingAudio = (id: string) => invoke<ArrayBuffer>("meeting_audio", { id });
