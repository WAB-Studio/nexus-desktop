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

/** A label of the tree (`LabelNode`), parents before their children. */
export type LabelNode = {
  id: string;
  parent_id: string | null;
  name: string;
  /** `project/subproject`. */
  path: string;
  depth: number;
  /** Meetings with it or a label inside it. */
  meetings: number;
  /** Labels inside it, at any depth. */
  inside: number;
};

export const meetingLabels = () => invoke<LabelNode[]>("meeting_labels");

/** `parent` `null`: at the top. */
export const addMeetingLabel = (parent: string | null, name: string) =>
  invoke<string>("add_meeting_label", { parent, name });

export const renameMeetingLabel = (id: string, name: string) => invoke<void>("rename_meeting_label", { id, name });

/** Onto a label of the same name, the two merge. */
export const moveMeetingLabel = (id: string, parent: string | null) =>
  invoke<void>("move_meeting_label", { id, parent });

export const deleteMeetingLabel = (id: string) => invoke<void>("delete_meeting_label", { id });

/** A meeting type (`#Demo`), with how many meetings have it. */
export type MeetingType = { id: string; name: string; meetings: number };

export const meetingTypes = () => invoke<MeetingType[]>("meeting_types");

export const addMeetingType = (name: string) => invoke<string>("add_meeting_type", { name });

/** Renamed to another type's name, the two merge. */
export const renameMeetingType = (id: string, name: string) => invoke<void>("rename_meeting_type", { id, name });

export const deleteMeetingType = (id: string) => invoke<void>("delete_meeting_type", { id });

/** The meeting's types, by name; missing ones are created. */
export const setMeetingTypes = (id: string, types: string[]) => invoke<void>("set_meeting_types", { id, types });
