// studyAid's breaks (RF-34): the only door to `commands/studyaid_rest.rs`. The core waits for the end of the one being taken
// and says it, also with the window closed. Types mirror `modules/studyaid/rest.rs` and `core/settings.rs`.
import { listen } from "@tauri-apps/api/event";
import type { Breaks, BreakNotice } from "../studyaid/platform";
import { invoke } from "./invoke";

export const breaks: Breaks = {
  // Without it there is only no notice.
  tell: (rest) => void invoke<void>("studyaid_break", { rest }).catch(() => {}),
  notice: () => invoke<BreakNotice | null>("studyaid_break_notice", {}),
  setNotice: (notice) => invoke<void>("set_studyaid_break_notice", { notice }),
  onNotice: (handler) => listen<BreakNotice>("studyaid-break-notice", (event) => handler(event.payload)),
};

/** Whether the window shows studyAid: no notice comes while the student looks at it. */
export const tellShown = (shown: boolean) => void invoke<void>("studyaid_shown", { shown }).catch(() => {});
