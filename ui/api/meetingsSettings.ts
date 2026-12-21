// Meetings' settings pages and search (`commands/meetings_settings.rs`). Types mirror Rust.
import { invoke } from "./invoke";
import type { NoteRemoved } from "./meetings";

export type MatchMode = "exact" | "ignore_case";

/** Where a correction reaches; a label also reaches the labels under it. */
export type CorrectionScope =
  | { kind: "everywhere" }
  | { kind: "label"; path: string }
  | { kind: "meeting"; id: string; title?: string | null };

/** A word Deepgram gets wrong and how it is written (`corrections::Correction`). */
export type Correction = { id: string; wrong: string; right: string; match_mode: MatchMode; scope: CorrectionScope };

export const meetingCorrections = () => invoke<Correction[]>("meeting_corrections");

/** Adds it, or changes the one with its id. */
export const saveMeetingCorrection = (correction: Correction) =>
  invoke<void>("save_meeting_correction", { correction });

export const deleteMeetingCorrection = (id: string) => invoke<void>("delete_meeting_correction", { id });

/** Where a search hit was found (`search::Found`). */
export type FoundIn = "title" | "summary" | "decision" | "action" | "question" | "transcript" | "label" | "person";

/** `text` holds the matched words between `MARK_START` and `MARK_END`; `at_ms` is when it was said. */
export type SearchHit = { found: FoundIn; text: string; at_ms: number | null };

export type SearchMatch = {
  id: string;
  title: string | null;
  started_at_ms: number;
  archived: boolean;
  hits: SearchHit[];
};

export const MARK_START = "\u0002";
export const MARK_END = "\u0003";

/** Every meeting whose texts hold all the typed words, newest first. */
export const findMeetings = (query: string) => invoke<SearchMatch[]>("find_meetings", { query });

export type Effort = "high" | "medium" | "low";

/** Meetings settings as saved (`core::settings::MeetingsSettings`). */
export type MeetingsPrefs = {
  /** Deepgram's language for every recording (`es`, `en`); `null` mixes them. The recorder's picker edits it too. */
  language: string | null;
  /** `null`: `defaultSummaryModel`. */
  summaryModel: string | null;
  summaryEffort: Effort;
  /** RF-30, as MT's choices: transcribe and summarise at once, transcribe only, wait for approval of Deepgram's
   * cost, or do nothing until the person processes it. */
  afterMeeting: AfterMeeting;
  /** MT's "Suggest labels": the summary puts the labels Claude finds on the meeting. */
  suggestLabels: boolean;
  /** RF-44: a short chime when someone in a meeting asks me something. */
  questionChime: boolean;
  /** RF-32's switch: off, no note is written or queued in Nodex, and meetings ended meanwhile are never sent. */
  syncNodex: boolean;
};

export type AfterMeeting = "automatic" | "transcribe_only" | "ask" | "nothing";

/** What the General, Deepgram and Summaries pages show (`MeetingsSettingsView`). */
export type MeetingsSettingsView = {
  settings: MeetingsPrefs;
  /** The same list as Settings › Claude (`claude::MODELS`). */
  claudeModels: string[];
  defaultSummaryModel: string;
  /** `null` when the credential store could not be read: unknown, not "no key". */
  hasDeepgramKey: boolean | null;
  /** Captions and a transcript will come: a key, or the fake Deepgram in test mode. */
  transcribes: boolean;
  mcpUrl: string;
  /** Sent as `Authorization: Bearer <key>`; null if the credential store failed. */
  mcpKey: string | null;
};

export const meetingsSettings = () => invoke<MeetingsSettingsView>("meetings_settings");

export const setMeetingsSettings = (settings: MeetingsPrefs) => invoke<void>("set_meetings_settings", { settings });

/** MT's "Test": the summaries' Claude answers, or why not. */
export const testMeetingSummaries = () => invoke<void>("test_meeting_summaries");

/** RF-30: Deepgram's estimated cost of a meeting waiting for approval, in millionths of a dollar. */
export const meetingCost = (id: string) => invoke<number>("meeting_cost", { id });

/** RF-30: pay for it (and the meetings held with it); processing goes on. */
/** `summarise` `false`: "Transcribe only" for this meeting, whatever the setting says. */
export const approveMeeting = (id: string, summarise: boolean) =>
  invoke<void>("approve_meeting", { id, summarise });

/** A meeting's note in Nodex (`sync::NoteState`, MT's `nodex_notes`). */
export type NoteState = {
  id: string;
  title: string | null;
  synced_at_ms: number | null;
  /** Why Nodex refused it the last time. */
  last_error: string | null;
  tries: number;
  removed: NoteRemoved | null;
};

export const meetingNotes = () => invoke<NoteState[]>("meeting_notes");

/** RF-32: a summarised meeting's note to Nodex, again or for the first time; never written twice. */
export const sendMeetingNote = (id: string) => invoke<void>("send_meeting_note", { id });

/** The meetings folder (`storage::Usage`), sizes in bytes. */
export type MeetingsUsage = { folder: string; bytes: number; audioBytes: number; meetings: number };

export type ExportKinds = { audio: boolean; transcripts: boolean; summaries: boolean; corrections: boolean };

/** What freeing space removed, or would remove (`storage::Freed`). */
export type Freed = { meetings: number; bytes: number };

export const meetingsStorage = () => invoke<MeetingsUsage>("meetings_storage");
export const openMeetingsFolder = () => invoke<void>("open_meetings_folder");
/** RF-75: the Chrome extension's folder, in Nexus's install folder. */
export const chromeExtensionFolder = () => invoke<string>("chrome_extension_folder");
export const openChromeExtensionFolder = () => invoke<void>("open_chrome_extension_folder");
/** Into a folder the person picks; `null` if the dialog was closed, else the export's folder. */
export const exportMeetings = (kinds: ExportKinds) => invoke<string | null>("export_meetings", { kinds });
/** The audio of transcribed meetings older than `days`; `dryRun` only counts. */
export const freeMeetingsAudio = (days: number, dryRun: boolean) =>
  invoke<Freed>("free_meetings_audio", { days, dryRun });

/** How a word came out written (`mistakes::Form`): how often and in how many meetings. */
export type WrittenForm = { text: string; times: number; meetings: number };

/** A word of the meeting that may have come out wrong (`mistakes::Suspect`). */
export type Suspect = { word: string; times: number; looks_like: string; looks_like_times: number };

/** A meeting's corrections view, as MT's: the corrections that reach it and its possible mistakes. */
export type WordReview = { fixed: Correction[]; suspects: Suspect[] };

export const meetingWordReview = (id: string) => invoke<WordReview>("meeting_word_review", { id });

/** How `typed` came out written in every meeting, most alike first. */
export const meetingWordForms = (typed: string) => invoke<WrittenForm[]>("meeting_word_forms", { typed });

/** A correction seen in a meeting's transcript, and how often (MT's Corrections card). */
export type SeenCorrection = { wrong: string; right: string; times: number };

export const meetingCorrectionsSeen = (id: string) => invoke<SeenCorrection[]>("meeting_corrections_seen", { id });
