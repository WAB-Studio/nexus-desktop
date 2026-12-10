// RF-44: meetings whose TimeLog project waits for the person. Mirrors `modules::meetings::time_entry::Entry`.
import { invoke } from "@tauri-apps/api/core";

export interface Project {
  id: string;
  name: string;
}

export interface MeetingTime {
  meeting: string;
  title: string;
  startedAtMs: number;
  durationMs: number;
  /** The likelier projects first. */
  candidates: Project[];
}

export const listMeetingTime = () => invoke<MeetingTime[]>("meeting_time_waiting");
/** Sent now, like Enter on a card: an error comes back for Retry (RF-39). */
export const fileMeetingTime = (meeting: string, project: Project) =>
  invoke<void>("meeting_time_file", { meeting, project });
