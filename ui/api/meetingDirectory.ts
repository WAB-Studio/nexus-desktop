// The meetings' people, labels tree and types (RF-33). Types mirror Rust (`modules/meetings/directory.rs`).
import { invoke } from "@tauri-apps/api/core";

/** Why a change was refused: `name_taken` (detail: the name there), `too_deep`, `inside_itself`, `is_me`, `failed`. */
export type DirectoryRefusal = { code: string; detail?: string };

export type Person = {
  id: string;
  name: string;
  /** The microphone's voice: renamed, never deleted. */
  me: boolean;
  meetings: number;
  /** Label paths set by hand. */
  labels: string[];
  /** Label paths of the meetings they spoke in. */
  learned: string[];
};

export const meetingPeople = () => invoke<Person[]>("meeting_people");

export const addMeetingPerson = (name: string) => invoke<string>("add_meeting_person", { name });

export const renameMeetingPerson = (id: string, name: string) => invoke<void>("rename_meeting_person", { id, name });

export const setMeetingMe = (id: string) => invoke<void>("set_meeting_me", { id });

/** `from`'s voices and labels become `into`'s, and `from` goes. */
export const mergeMeetingPeople = (from: string, into: string) => invoke<void>("merge_meeting_people", { from, into });

export const deleteMeetingPerson = (id: string) => invoke<void>("delete_meeting_person", { id });

export const setMeetingPersonLabels = (id: string, labels: string[]) =>
  invoke<void>("set_meeting_person_labels", { id, labels });
