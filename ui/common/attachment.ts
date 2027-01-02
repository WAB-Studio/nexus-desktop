// What may go with a phrase, and how much of it.

/** The longest phrase the bar takes; the core refuses longer ones too. */
export const MAX_PHRASE = 4000;
/** RF-49: the longest pasted text that goes beside the phrase; the core refuses longer ones too. */
export const MAX_PASTED = 100_000;

/** RF-49: an image (any photo or screenshot, redrawn as PNG or JPEG when needed) or a PDF sent with a new phrase. */
export interface Attachment {
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
  /** Base64, without the `data:` prefix. */
  data: string;
}
