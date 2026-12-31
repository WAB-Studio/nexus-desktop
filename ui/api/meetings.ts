// Tauri commands and events for the meetings area. Types mirror Rust.
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";
import type { CommandStatus } from "./outbox";

/** `other`: any app recorded by hand from the view. */
export type MeetingApp = "meet" | "teams" | "zoom" | "slack" | "discord" | "other";

export type MeetingPrompt =
  | { kind: "record"; id: string; app: MeetingApp; title: string }
  | { kind: "recover"; id: string; app: MeetingApp; title: string; started_at_ms: number };

/** Why live captions don't run (`live::Trouble`). */
/** Why Deepgram doesn't caption or transcribe (`live::Trouble`); `stopped` only for captions, `other` only for transcription. */
export type DeepgramTrouble = "no_key" | "refused" | "no_credit" | "rate_limited" | "unreachable" | "stopped" | "other";

/**
 * Live captions of one recording (RF-30): the last final lines and the one being heard; `live` once Deepgram has
 * answered, `trouble` why it won't (kept while the recording lasts).
 */
export type Caption = {
  id: string;
  app: MeetingApp;
  lines: string[];
  partial: string;
  live: boolean;
  trouble: DeepgramTrouble | null;
};

/** What processing does now, or what it waits for; `failed` waits for `retryMeeting`, `approval` for `approveMeeting`. */
export type ProcessingStep =
  | "deepgram_key"
  | "approval"
  | "paused"
  | "unreachable"
  | "transcribing"
  | "summarizing"
  | "queued"
  | "failed";

/** What one channel of a recording does now (`recorder::ChannelNow`). */
export type ChannelNow = {
  /** Since when it hears its current source; `null` while it has none (no microphone). */
  since_ms: number | null;
  /** Its source ended on its own (unplugged, program gone) or couldn't open. */
  stopped_at_ms: number | null;
  /** Something above silence came since `since_ms`. */
  heard: boolean;
};

export type MeetingStage =
  | { kind: "asking" }
  /**
   * `shares_mic`: another meeting records at the same time, on the same mic (RF-29). It has recorded
   * `(paused_at_ms ?? now) - started_at_ms - paused_ms`.
   */
  | {
      kind: "recording";
      started_at_ms: number;
      /** RF-31: the Discord server guessed from its window title. */
      server?: string | null;
      shares_mic?: boolean;
      paused?: boolean;
      paused_ms: number;
      paused_at_ms: number | null;
      others: Others;
      mic: Mic | null;
      others_now: ChannelNow;
      mic_now: ChannelNow;
      /** The program the others follow is no longer running. */
      program_gone: boolean;
      /** The last time Windows moved a channel (0 the others, 1 the mic) to another default device. */
      moved?: { channel: number; from: string; to: string; at_ms: number } | null;
    }
  | {
      kind: "processing";
      step: ProcessingStep;
      started_at_ms: number;
      ended_at_ms: number | null;
      /** How long it recorded, pauses left out. */
      duration_ms: number;
      /** Too short to process without asking: its approval asks whether to process it at all (R4-18). */
      short: boolean;
      /** Why Deepgram failed on the last try, while it waits or failed. */
      trouble?: DeepgramTrouble | null;
      /** Failed because Claude's summary was refused: MT's condition (`not_the_schema`). */
      refused?: string | null;
    }
  | { kind: "interrupted"; started_at_ms: number };

/** A meeting followed now (`overview::Current`). */
export type CurrentMeeting = { id: string; app: MeetingApp; title: string; stage: MeetingStage };

/** Where an item was said: the turn it cites (`model::Evidence`). */
export type Evidence = {
  utterance_ordinal: number;
  start_ms: number;
  end_ms: number;
  speaker_label: string;
  quoted_text: string;
};

/** One run of Deepgram or Claude (`model::Run`). */
export type Run = { provider: string; model: string | null; at_ms: number };

/** What became of an action item (`model::ActionState`). */
export type ActionState = "open" | "done" | "dropped";

/** An action item's state and owner's name, by its ordinal in the run (`model::ActionProgress`). */
export type ActionProgress = { ordinal: number; state: ActionState; owner: string | null };

/** One accepted summary of a meeting (`model::SummaryVersion`). */
export type SummaryVersion = { run: string; written_by: string; accepted_at_ms: number; shown: boolean };

/** How the Nodex note went after the summary changed (`renote::Renoted`). */
export type Renoted = "replaced" | "kept" | "refused" | "waiting" | "off" | "removed";

/** RF-65: a meeting's note no longer in Nodex (`sync::Removed`). */
export type NoteRemoved = "trashed" | "gone";

/** A meeting in the store (`overview::Past`), in Meeting Transcriber's terms, with its Nodex note. */
export type PastMeeting = {
  id: string;
  app: MeetingApp;
  title: string | null;
  /** What it was recorded from: `zoom · Weekly sync`. */
  context: string;
  started_at_ms: number;
  duration_ms: number | null;
  language: string;
  archived: boolean;
  audio_removed: boolean;
  abstract: string | null;
  /** Paths of the labels tree (`project/subproject`). */
  labels: string[];
  /** Type names (`Demo`), by name. */
  types: string[];
  summary: string | null;
  decisions: { statement: string; evidence: Evidence }[];
  actions: { statement: string; due_date: string | null; evidence: Evidence }[];
  open_questions: { question: string; evidence: Evidence }[];
  /** Who each voice is (`ch0:speaker_1`, `ch1:speaker_0` the mic), as named in "Who is who". */
  voices: Record<string, string>;
  transcribed: Run | null;
  summarised: Run | null;
  /** One per item of `actions`, in the same order. */
  action_progress: ActionProgress[];
  /** Every accepted summary, newest first; one is `shown`. */
  summaries: SummaryVersion[];
  /** The newest summary was refused: MT's condition (`not_the_schema`…); `last`: an earlier one is still shown. */
  refusal: { condition: string; last: boolean } | null;
  /** What Nexus mended in the summary shown instead of refusing it, as MT would have (`no_such_turn`…). */
  mended: { condition: string; count: number }[];
  /** MT's rule: a half may be deleted only while the other one stays. */
  removable: { audio: boolean; transcript: boolean };
  note: { title: string; folder: string; status: CommandStatus } | null;
  /** Its note, or the edit for its new summary, waits for Nodex to answer (R4-02). */
  note_waiting: boolean;
  /** Nodex took a note for it, wherever that note is now. */
  note_sent: boolean;
  note_removed: NoteRemoved | null;
};

/** One turn of the transcript (`model::Turn`); `confidence` 0 marks a line maybe said in another meeting (RF-29). */
export type Turn = {
  ordinal: number;
  channel: number | null;
  speaker_label: string;
  start_ms: number;
  end_ms: number;
  text: string;
  confidence: number | null;
};

/**
 * A program whose audio can be recorded (`sources::Source`): `title` its own name, `window` one of its windows' titles
 * (empty when it plays without a window), `playing` whether it plays audio now.
 */
export type Source = { process_id: number; name: string; title: string; window: string; playing: boolean };

/** A Chrome tab the Nexus extension records (`sources::Tab`): `name` its title, `app` the call app its site is. */
export type Tab = { id: number; name: string; app: MeetingApp };

/** "The others": everything the machine plays, one program, or one Chrome tab (`sources::Others`). */
export type Others = { kind: "all" } | ({ kind: "program" } & Source) | ({ kind: "tab" } & Tab);

/** "Me": a microphone, `id` `null` the default one (`sources::Mic`); no microphone is `null` where it is taken. */
export type Mic = { id: string | null; name: string };

export type Microphone = { id: string; name: string; default: boolean };

/** One ~50 ms reading of a meter, in dBFS (`meter::Level`); `meeting` `null` before recording. */
export type Level = { meeting: string | null; channel: "app" | "mic"; rms: number; peak: number };

export type MeetingAnswer = "record" | "not_now" | "keep" | "discard";

export const meetingPrompts = () => invoke<MeetingPrompt[]>("meeting_prompts");

/** The prompt window as tall as its content; the core caps it and keeps it in its corner. */
export const fitMeetingPrompt = (height: number) => invoke<void>("fit_meeting_prompt", { height });

export const answerMeetingPrompt = (id: string, answer: MeetingAnswer) =>
  invoke<void>("answer_meeting_prompt", { id, answer });

export const meetingCaptions = () => invoke<Caption[]>("meeting_captions");

export const onCaptionsChanged = (handler: (captions: Caption[]) => void) =>
  listen<Caption[]>("meeting-captions-changed", (event) => handler(event.payload));

/** Meetings were removed behind the view's back (a test run's reset): read them again (`runtime::HISTORY_CHANGED`). */
export const onMeetingsHistoryChanged = (handler: () => void) => listen("meetings-history-changed", handler);

export const onMeetingsChanged = (handler: (prompts: MeetingPrompt[]) => void) =>
  listen<MeetingPrompt[]>("meetings-changed", (event) => handler(event.payload));

export const meetingsNow = () => invoke<CurrentMeeting[]>("meetings_now");

export const onMeetingsNowChanged = (handler: (now: CurrentMeeting[]) => void) =>
  listen<CurrentMeeting[]>("meetings-now-changed", (event) => handler(event.payload));

export const meetingsHistory = () => invoke<PastMeeting[]>("meetings_history");

export const meetingTranscript = (id: string) => invoke<Turn[]>("meeting_transcript", { id });

/** `false`: under 5 s, discarded instead of kept. */
export const stopMeeting = (id: string) => invoke<boolean>("stop_meeting", { id });

/** Back to processing after `failed`. */
export const retryMeeting = (id: string) => invoke<void>("retry_meeting", { id });

/** A past meeting, or one stuck in processing, with its recording and transcript; its Nodex note stays. */
export const deleteMeeting = (id: string) => invoke<void>("delete_meeting", { id });

/** RF-30: the Deepgram key; an empty one is refused. */
export const setDeepgramKey = (key: string) => invoke<void>("set_deepgram_key", { key });
/** RF-30: the only way the Deepgram key is deleted. */
export const removeDeepgramKey = () => invoke<void>("remove_deepgram_key");

export const meetingSources = () => invoke<Source[]>("meeting_sources");

export const meetingMicrophones = () => invoke<Microphone[]>("meeting_microphones");

/** RF-27: recording from the view's Start; `mic` `null` records no microphone. The language is the Meetings setting. */
export const startMeeting = (others: Others, mic: Mic | null) => invoke<string>("start_meeting", { others, mic });

/** The recorder's choices remembered for the next meeting (`defaults::Defaults`); `program` `null` is all audio. */
export type RecordingDefaults = {
  program: string | null;
  mic: { kind: "default" } | { kind: "device"; id: string; name: string } | { kind: "none" };
};

export const meetingRecordingDefaults = () => invoke<RecordingDefaults>("meeting_recording_defaults");

/** Mid-recording: "the others" hear another program or all audio; refused (`source`) if it can't be opened. */
export const changeMeetingOthers = (id: string, others: Others) =>
  invoke<void>("change_meeting_others", { id, others });

/** Mid-recording: another microphone, or none (`null`). */
export const changeMeetingMic = (id: string, mic: Mic | null) => invoke<void>("change_meeting_mic", { id, mic });

export const pauseMeeting = (id: string, paused: boolean) => invoke<void>("pause_meeting", { id, paused });

// The core runs `meeting_meter` and `stop_meeting_meter` on different threads: sent back to back (the view's cleanup
// then its next effect), the stop could land after the start and leave the meters dead. Each waits for the last.
let meterCalls: Promise<unknown> = Promise.resolve();
const inTurn = (call: () => Promise<void>) => {
  const next = meterCalls.then(call, call);
  meterCalls = next.catch(() => {});
  return next;
};

/** The meters measure these until `stopMeetingMeter` (nothing is recorded). */
export const meetingMeter = (others: Others | null, mic: Mic | null) =>
  inTurn(() => invoke<void>("meeting_meter", { others, mic }));

export const stopMeetingMeter = () => inTurn(() => invoke<void>("stop_meeting_meter"));

export const onLevel = (handler: (level: Level) => void) =>
  listen<Level>("meeting-level", (event) => handler(event.payload));

export const renameMeeting = (id: string, title: string) => invoke<void>("rename_meeting", { id, title });

/** Labels are paths of the labels tree (`project/subproject`). */
export const setMeetingLabels = (id: string, labels: string[]) =>
  invoke<void>("set_meeting_labels", { id, labels });

export const setMeetingVoices = (id: string, voices: Record<string, string>) =>
  invoke<void>("set_meeting_voices", { id, voices });

/** MT's Archive / Unarchive: an archived meeting leaves the list. */
export const archiveMeeting = (id: string, archived: boolean) => invoke<void>("archive_meeting", { id, archived });

/** MT's "Summaries": shows an earlier summary; the Nodex note follows it. */
export const showMeetingSummary = (id: string, run: string) =>
  invoke<Renoted>("show_meeting_summary", { id, run });

/** MT's "Summarise again": a new summary from the transcript, shown over the earlier ones; `null` when it was
 * refused (the meeting's `refusal` says why). */
export const summariseMeetingAgain = (id: string) => invoke<Renoted | null>("summarise_meeting_again", { id });

/** MT's Stop while a summary is made: the run is dropped, the summary shown stays. */
export const stopMeetingSummary = (id: string) => invoke<void>("stop_meeting_summary", { id });

/** An action item of the summary shown; an empty owner or date clears it. */
export const setMeetingAction = (
  id: string,
  ordinal: number,
  change: { state: ActionState; owner: string | null; due_date: string | null },
) => invoke<void>("set_meeting_action", { id, ordinal, change });

export const deleteMeetingAudio = (id: string) => invoke<void>("delete_meeting_audio", { id });

export const deleteMeetingTranscript = (id: string) => invoke<void>("delete_meeting_transcript", { id });

/** RF-65: the meeting's note to Nodex's trash. */
export const removeMeetingNote = (id: string) => invoke<void>("remove_meeting_note", { id });

/** RF-65: the note back from Nodex's trash, then up to date with the summary; fails `title_taken`. */
export const restoreMeetingNote = (id: string) => invoke<Renoted>("restore_meeting_note", { id });

/** RF-65: whether the note is still in Nodex (at most every 5 min per meeting); `true` when that changed. */
export const checkMeetingNote = (id: string) => invoke<boolean>("check_meeting_note", { id });

/** RF-28: whether a recording shows its notification while the main window is minimized or closed. */
export const meetingNotification = () => invoke<boolean>("meeting_notification");

export const setMeetingNotification = (on: boolean) => invoke<void>("set_meeting_notification", { on });

/** The recordings whose notification shows now, for the prompt window. */
export const meetingNotificationsShown = () => invoke<string[]>("meeting_notifications_shown");

export const onMeetingNotificationsShown = (handler: (ids: string[]) => void) =>
  listen<string[]>("meeting-notifications-changed", (event) => handler(event.payload));

export const closeMeetingNotification = (id: string) => invoke<void>("close_meeting_notification", { id });
