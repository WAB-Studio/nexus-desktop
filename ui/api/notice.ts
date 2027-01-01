// The notice on another screen (RF-69) or the capybara at the end of a break (RF-34), both `other_screen.rs`: what it shows comes with the page, set by the core.
import { emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export interface NoticeView {
  title: string;
  body: string;
  /** What a click does: the notification's only action, as a click on Windows' toast. */
  action: string | null;
  /** It is the capybara, with what turns it off for good. */
  peek: { label: string; action: string } | null;
}

export const notice = (window as unknown as { __NEXUS_NOTICE__?: NoticeView }).__NEXUS_NOTICE__ ?? null;

export const closeNotice = () => getCurrentWindow().destroy();

/** The same event a toast's button sends (`toast.rs`'s `NOTIFICATION_ACTION`). */
export const runNoticeAction = (action: string) => emit("notification-action", action);
