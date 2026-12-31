import { ART, type Art, type ArtSlot } from "studyaid-client/community";
import { base64 } from "../../common/useAttachment";
import i18n from "../i18n";
import { encodeCanvas } from "../lib/images";

/** As wide as it is ever shown, twice for a dense screen. */
const WIDEST: Record<ArtSlot, number> = { avatar: 512, banner: 2000 };
const QUALITY = 0.85;

/** The middle of an image in the slot's shape and under its limit. Always drawn again, so nothing the file carries (where
 * a photo was taken) is left. */
export async function cropImage(slot: ArtSlot, file: Blob): Promise<Art> {
  const { ratio, imageBytes } = ART[slot];
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error(i18n.t("errors.imageUnreadable", { ns: "common" }));
  });
  const width = Math.min(picture.width, picture.height * ratio);
  const height = width / ratio;
  const canvas = document.createElement("canvas");
  try {
    for (let wide = Math.min(width, WIDEST[slot]); ; wide *= 0.8) {
      canvas.width = Math.max(1, Math.round(wide));
      canvas.height = Math.max(1, Math.round(wide / ratio));
      canvas
        .getContext("2d")!
        .drawImage(picture, (picture.width - width) / 2, (picture.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
      const blob = await encodeCanvas(canvas, QUALITY);
      if (blob.size <= imageBytes) return { kind: "image", src: `data:${blob.type};base64,${await base64(blob)}` };
    }
  } finally {
    picture.close();
  }
}
