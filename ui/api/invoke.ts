// Every Tauri command goes through here (RF-67): a failure is recorded in the log, by the command's name and its
// `{ code, detail }`, never its arguments (they can hold notes or amounts), and then rejects as it would have.
import { invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
import { errorCode, errorDetail } from "./errors";

export async function invoke<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args, options);
  } catch (error) {
    const detail = typeof error === "string" ? error : errorDetail(error);
    // Recording never fails the call, and its own failure is not recorded: that would loop.
    Promise.resolve()
      .then(() => tauriInvoke("log_ui_error", { command, code: errorCode(error), detail }))
      .catch(() => {});
    throw error;
  }
}
