import { useState, type ClipboardEvent, type DragEvent } from "react";
import { MAX_PASTED, MAX_PHRASE, type Attachment } from "../api/interpret";

// What Claude reads as it is; any other image is redrawn as a PNG.
const READ: string[] = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;
// Claude's vision works at this long edge at most; larger pictures only cost time and tokens.
const LONG_EDGE = 1568;
// A pasted text with a line break from this length on is a document to attach, not a phrase.
const PARAGRAPHS_FROM = 500;

/** A pasted text that becomes an attachment instead of the phrase: over `MAX_PHRASE`, or paragraphs. */
const isDocument = (text: string) =>
  text.length > MAX_PHRASE || (text.length >= PARAGRAPHS_FROM && /\n/.test(text.trim()));

/** A file's bytes as base64, without the `data:` before them. */
export const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// A format Claude doesn't read (bmp, gif, heic, tiff…) is redrawn as a PNG; over the size or the long edge, as a
// JPEG with the long edge at `LONG_EDGE`. Only the size cap is left after that.
async function read(file: File): Promise<Attachment> {
  const mediaType = file.type as Attachment["mediaType"];
  if (mediaType === "application/pdf") return { mediaType, data: await base64(file) };
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const big = scale < 1 || file.size > MAX_BYTES;
  if (!big && READ.includes(file.type)) {
    bitmap.close();
    return { mediaType, data: await base64(file) };
  }
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = big ? "image/jpeg" : "image/png";
  const blob = await canvas.convertToBlob({ type, quality: 0.85 });
  if (blob.size > MAX_BYTES) throw new Error("too big");
  return { mediaType: type, data: await base64(blob) };
}

/** RF-49: an image (a receipt, notes…) or a PDF pasted or dropped on the bar or Home's ask field, kept only in memory;
 * a long pasted text (`isDocument`) is kept beside the phrase as `pasted` instead of filling it. `onRefused` gets an
 * i18n code under `bar.errors`. Other files are ignored, and a short text pastes into the field as always. */
export function useAttachment(onRefused: (code: string) => void) {
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [pasted, setPasted] = useState<string | null>(null);

  const take = (files: FileList | undefined) => {
    const file = Array.from(files ?? []).find((file) => file.type.startsWith("image/") || file.type === "application/pdf");
    if (!file) return false;
    if (file.type === "application/pdf" && file.size > MAX_BYTES) onRefused("image_too_big");
    else read(file).then(setAttachment, (error) => onRefused(error?.message === "too big" ? "image_too_big" : "image_type"));
    return true;
  };

  const onPaste = (event: ClipboardEvent) => {
    if (take(event.clipboardData?.files)) return event.preventDefault();
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!isDocument(text)) return;
    event.preventDefault();
    if (text.length > MAX_PASTED) onRefused("pasted_too_long");
    else setPasted(text);
  };
  const onDragOver = (event: DragEvent) => event.preventDefault();
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    take(event.dataTransfer?.files);
  };

  return {
    attachment,
    attach: setAttachment,
    clear: () => setAttachment(null),
    pasted,
    clearPasted: () => setPasted(null),
    onPaste,
    onDragOver,
    onDrop,
  };
}
