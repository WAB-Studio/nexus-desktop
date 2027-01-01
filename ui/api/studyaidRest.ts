// studyAid's breaks (RF-34): the only door to `commands/studyaid_rest.rs`. The core waits for the end of the one being taken
// and says it, also with the window closed. Types mirror `modules/studyaid/rest.rs` and `core/settings.rs`.
import { listen } from "@tauri-apps/api/event";
import { call } from "./studyaid";

export interface Break {
  /** The exercise that waits. */
  exerciseId: string;
  /** Unix ms, whole. */
  ends: number;
  /** What the notice says, and what turns it off, in the student's language. */
  line: string;
  off: string;
}

/** Hours of the day, 0 to 23: from `from` until `to`, which may be the next day's. */
export interface BreakNotice {
  on: boolean;
  from: number;
  to: number;
}

/** `null`: the student went on. Without it there is only no notice. */
export const tellBreak = (rest: Break | null) => void call<void>("studyaid_break", { rest }).catch(() => {});

/** Whether the window shows studyAid: no notice comes while the student looks at it. */
export const tellShown = (shown: boolean) => void call<void>("studyaid_shown", { shown }).catch(() => {});

/** `null` where it would never show. */
export const breakNotice = () => call<BreakNotice | null>("studyaid_break_notice", {});
export const setBreakNotice = (notice: BreakNotice) => call<void>("set_studyaid_break_notice", { notice });
export const onBreakNotice = (handler: (notice: BreakNotice) => void) =>
  listen<BreakNotice>("studyaid-break-notice", (event) => handler(event.payload));
