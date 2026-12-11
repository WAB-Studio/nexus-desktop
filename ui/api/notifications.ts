// The notification switches in Settings › Focus (RF-47). Types mirror `notifications::NotificationsView` in Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** The tray's mute: until a Unix ms, or until turned back on. */
export type Mute = { until: number } | "until_on";

export interface NotificationsView {
  kinds: { kind: string; on: boolean }[];
  muted: Mute | null;
}

export const notificationSettings = () => invoke<NotificationsView>("notification_settings");

export const setNotificationKind = (kind: string, on: boolean) => invoke<void>("set_notification_kind", { kind, on });

export const onNotificationsChanged = (handler: (view: NotificationsView) => void) =>
  listen<NotificationsView>("notifications-changed", (event) => handler(event.payload));
