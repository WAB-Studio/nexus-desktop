import i18n from "../i18n";
import type { ImageInput } from "studyaid-client/api";

const SENDABLE = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
/** Small enough to keep as it is: a screenshot stays sharp. */
const KEEP_BYTES = 1.5 * 1024 * 1024;

/**
 * An image ready to upload: kept as it is when it is small and its longest side fits `maxSide`;
 * otherwise scaled down and re-encoded as WebP (JPEG where WebView2 cannot), so the data repo
 * does not grow with every photo of a screen.
 */
export async function shrinkImage(file: Blob, maxSide: number): Promise<ImageInput> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= KEEP_BYTES && SENDABLE.has(file.type)) {
    bitmap.close();
    return { mediaType: file.type as ImageInput["mediaType"], base64: await blobToBase64(file) };
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
  const webp = await encode("image/webp");
  const blob = webp?.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!blob) throw new Error(i18n.t("errors.imageUnreadable", { ns: "common" }));
  return { mediaType: blob.type as ImageInput["mediaType"], base64: await blobToBase64(blob) };
}

/** Base64 of a Blob, without the data: prefix. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
}
