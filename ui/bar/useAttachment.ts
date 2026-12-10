import { useState, type ClipboardEvent, type DragEvent } from "react";
import type { Attachment } from "../api/interpret";

const TYPES: string[] = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
const MAX_BYTES = 5 * 1024 * 1024;
// Claude's vision works at this long edge at most; larger pictures only cost time and tokens.
const LONG_EDGE = 1568;

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// Over the size or the long edge, the picture is redrawn as a JPEG with the long edge at `LONG_EDGE`.
async function read(file: File): Promise<Attachment> {
  const mediaType = file.type as Attachment["mediaType"];
  if (mediaType === "application/pdf") return { mediaType, data: await base64(file) };
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_BYTES) {
    bitmap.close();
    return { mediaType, data: await base64(file) };
  }
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return { mediaType: "image/jpeg", data: await base64(jpeg) };
}

/** RF-45: a receipt pasted or dropped on the bar, kept only in memory. `onRefused` gets an i18n code under
 * `bar.errors`. Other files are ignored, so a pasted text works as always. */
export function useAttachment(onRefused: (code: string) => void) {
  const [attachment, setAttachment] = useState<Attachment | null>(null);

  const take = (files: FileList | undefined) => {
    const file = Array.from(files ?? []).find((file) => TYPES.includes(file.type));
    if (!file) return false;
    if (file.type === "application/pdf" && file.size > MAX_BYTES) onRefused("image_too_big");
    else read(file).then(setAttachment, () => onRefused("image_type"));
    return true;
  };

  const onPaste = (event: ClipboardEvent) => {
    if (take(event.clipboardData?.files)) event.preventDefault();
  };
  const onDragOver = (event: DragEvent) => event.preventDefault();
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    take(event.dataTransfer?.files);
  };

  return { attachment, clear: () => setAttachment(null), onPaste, onDragOver, onDrop };
}
