// Every Tauri command goes through here (RF-67): the journey records its start, and its end with how long it took;
// a failure by its `{ code, detail }`, never its arguments (they can hold notes or amounts). The call then resolves
// or rejects as it would have.
import { invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
import { track } from "../journey/journey";
import { errorCode, errorDetail } from "./errors";

// Asked every few seconds or on every frame: only their failures are recorded.
const QUIET = new Set([
  "log_entries",
  "log_journey",
  "sync_jobs",
  "history",
  "gmail_accounts",
  "meeting_meter",
  "meeting_captions",
  "meeting_live",
  "report_bar_state",
  "keep_view",
  "view_cache",
  "fit_tray_menu",
  "fit_meeting_prompt",
  "test_mcp_status",
  "session_status",
  "wake_training_state",
]);

/** `journey`: what the call is called there and whether only its failure is recorded, for a command that does many
 * things; else the command's name. */
export async function invoke<T>(
  command: string,
  args?: InvokeArgs,
  options?: InvokeOptions,
  { name = command, quiet = QUIET.has(command) }: { name?: string; quiet?: boolean } = {},
): Promise<T> {
  const started = performance.now();
  const ms = () => `${Math.round(performance.now() - started)} ms`;
  if (!quiet) track(`${name} started`);
  try {
    const result = await tauriInvoke<T>(command, args, options);
    if (!quiet) track(`${name} ok ${ms()}`);
    return result;
  } catch (error) {
    const detail = typeof error === "string" ? error : errorDetail(error);
    track(`${name} failed ${ms()}: ${errorCode(error)}${detail ? `: ${detail}` : ""}`, "warn");
    throw error;
  }
}
