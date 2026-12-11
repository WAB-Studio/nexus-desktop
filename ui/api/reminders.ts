// RF-62: the reminders and alarms still to ring, and Nexus's local MCP for other Claude apps. Types mirror Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface Reminder {
  id: string;
  text: string;
  /** Unix ms. */
  atMs: number;
  alarm: boolean;
  /** Set by another Claude app through the local MCP. */
  fromClaude: boolean;
}

export const upcomingReminders = () => invoke<Reminder[]>("upcoming_reminders");
export const cancelReminder = (id: string) => invoke<void>("cancel_upcoming_reminder", { id });
export const moveReminder = (id: string, atMs: number) => invoke<void>("move_reminder", { id, atMs });

/** `claude mcp add`'s address and key. */
export const localMcp = () => invoke<{ url: string; key: string }>("local_mcp");

export const onRemindersChanged = (handler: () => void) => listen("reminders-changed", () => handler());
