// Backup to the person's own Google Drive (RF-66): Tauri commands and events. Types mirror the core's backup commands.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface BackupStatus {
  connected: boolean;
  /** The Google account's address. */
  account: string | null;
  active: boolean;
  /** Meeting audio goes into the copies. */
  audio: boolean;
  /** ISO instant of the last good copy. */
  last: string | null;
  /** Bytes the copies take in Drive. */
  size: number | null;
  running: boolean;
  /** The last try's error code; the UI shows its text. */
  error: string | null;
}

/** A new recovery phrase and the 1-based positions of the three words to type back. */
export interface BackupPhrase {
  phrase: string[];
  check: number[];
}

export interface BackupCopy {
  id: string;
  /** ISO instant. */
  date: string;
  size: number;
}

export const backupStatus = () => invoke<BackupStatus>("backup_status");
/** Opens Google's consent in the browser; answers once the person is back. */
export const backupConnect = () => invoke<BackupStatus>("backup_connect");
/** Turn on and Change phrase: a new phrase, not in use until `backupConfirm`. */
export const backupActivate = () => invoke<BackupPhrase>("backup_activate");
/** The words at `check`'s positions, in that order; fails with `wrong_words`. */
export const backupConfirm = (words: string[]) => invoke<BackupStatus>("backup_confirm", { words });
export const backupNow = () => invoke<void>("backup_now");
export const backupSetAudio = (on: boolean) => invoke<BackupStatus>("backup_set_audio", { on });
/** Newest first. */
export const backupCopies = () => invoke<BackupCopy[]>("backup_copies");
/** Fails with `wrong_phrase`; on success the app restarts. */
export const backupRestore = (id: string, phrase: string) => invoke<void>("backup_restore", { id, phrase });
export const backupDisconnect = () => invoke<BackupStatus>("backup_disconnect");

export const onBackupChanged = (handler: (status: BackupStatus) => void) =>
  listen<BackupStatus>("backup-changed", (event) => handler(event.payload));
