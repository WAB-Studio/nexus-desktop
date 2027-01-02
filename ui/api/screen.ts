// RF-57: Claude looked at the screen with `capture_screen`. Mirrors `screen` in Rust.
import { listen } from "@tauri-apps/api/event";
import type { Attachment } from "../common/attachment";

/** The frame Claude took, a base64 PNG, for the bar's thumbnail. */
export const onScreenShared = (handler: (shot: Attachment) => void) =>
  listen<{ data: string }>("screen-shared", (event) => handler({ mediaType: "image/png", data: event.payload.data }));
