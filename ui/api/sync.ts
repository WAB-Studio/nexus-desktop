// The Sync view (RF-39): background jobs no one waits on. Types mirror `core::background`.
import { invoke } from "./invoke";

export type SyncJob = "timelog" | "meetings" | "gmail" | "backup" | "studyaid";

export interface SyncStatus {
  job: SyncJob;
  /** `paused` while the test MCP is on. */
  state: "ok" | "waiting" | "failing" | "paused";
  /** Items still waiting, such as meetings in processing. */
  pending: number;
  /** Unix milliseconds. */
  lastAttemptMs: number | null;
  nextRetryMs: number | null;
  /** Why the last try failed; the UI shows the `code`'s text. */
  error: { code: "unavailable" | "failed" | "sign_in_required" | "unknown"; detail: string } | null;
  /** What the last good try sent, when the job counts it (TimeLog's days). */
  lastItems: number | null;
}

export const syncJobs = () => invoke<SyncStatus[]>("sync_jobs");

/** "Run now": the job stops waiting and tries again; answers once the try ends, `null` if it took too long. */
export const retrySync = (job: SyncJob) => invoke<SyncStatus | null>("retry_sync", { job });
