// The notice on another screen (RF-69) or the capybara at the end of a break (RF-34), both `other_screen.rs`: what it shows comes with the page, set by the core.
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export interface NoticeView {
  title: string;
  body: string;
  /** What a click does: the notification's only action, as a click on Windows' toast. */
  action: string | null;
  /** It is the capybara, with what turns it off for good. */
  peek: { label: string; action: string } | null;
}

/** Nexus is updating before it opens (`updater.rs`). */
export interface UpdatingView {
  title: string;
  progress: true;
}

/** The percent downloaded. */
export const onUpdateProgress = (handler: (percent: number) => void) =>
  listen<number>("update-progress", (event) => handler(event.payload));

export const notice = (window as unknown as { __NEXUS_NOTICE__?: NoticeView | UpdatingView }).__NEXUS_NOTICE__ ?? null;

export const closeNotice = () => getCurrentWindow().destroy();

/** The same event a toast's button sends (`toast.rs`'s `NOTIFICATION_ACTION`). */
export const runNoticeAction = (action: string) => emit("notification-action", action);
