// The Sync view (RF-39): background jobs no one waits on. Types mirror `core::background`.
import { invoke } from "@tauri-apps/api/core";

export type SyncJob = "timelog" | "meetings" | "gmail";

export interface SyncStatus {
  job: SyncJob;
  /** `paused` while the test MCP is on. */
  state: "ok" | "waiting" | "failing" | "paused";
  /** Items still waiting, such as meetings in processing. */
  pending: number;
  /** Unix milliseconds. */
  lastAttemptMs: number | null;
  nextRetryMs: number | null;
  error: string | null;
}

export const syncJobs = () => invoke<SyncStatus[]>("sync_jobs");

/** "Retry now": the job stops waiting and tries again. */
export const retrySync = (job: SyncJob) => invoke<void>("retry_sync", { job });
