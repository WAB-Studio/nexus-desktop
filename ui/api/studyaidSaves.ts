// The student's files and their active time on this PC: the only door to `commands/studyaid_saves.rs`. The core owns both:
// it keeps an edit encrypted, sends it and tries again by itself, also with the window closed or after Nexus starts again.
import { listen } from "@tauri-apps/api/event";
import type { ActiveTime, OpenedFile, Saving, UnsavedFile } from "../studyaid/platform";
import { invoke } from "./invoke";

/** Sent at every letter: only a failure is in the journey. */
const quietly = <T>(command: string, args: Record<string, unknown> = {}) => invoke<T>(command, args, undefined, { quiet: true });

export const saving: Saving = {
  edit: (edit) => quietly("studyaid_edit_file", { edit }),
  open: (file) => quietly<OpenedFile>("studyaid_open_file", { file }),
  flush: (exerciseId) => invoke("studyaid_flush_work", { exerciseId }),
  conflict: (file) => invoke<{ mine: string; theirs: string }>("studyaid_file_conflict", { file }),
  resolve: (file, keep) => invoke<OpenedFile>("studyaid_resolve_file", { file, keep }),
  unsaved: () => quietly<UnsavedFile[]>("studyaid_unsaved_files"),
  onUnsaved: (handler) => listen<UnsavedFile[]>("studyaid-unsaved-files", (event) => handler(event.payload)),
  active: (exerciseId, recorded) => quietly("studyaid_active", { exerciseId, recorded }),
  away: (exerciseId) => quietly("studyaid_away", { exerciseId }),
  onTime: (handler) => listen<ActiveTime>("studyaid-active-time", (event) => handler(event.payload)),
};
