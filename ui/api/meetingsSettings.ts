// Meetings' settings pages and search (`commands/meetings_settings.rs`). Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";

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
