// The postcard's image. It is drawn here and goes only where the student copies or saves it.
import { INK } from "../capybara/scenes/postcard";
import { dataUri } from "../curriculum/CourseLogo";

export const CARD = { width: 1200, height: 630 };
/** The room the drawing leaves for the text. */
const TEXT = { x: 690, y: 80, width: 440, height: 340 };
const MOST_NAMES = 4;

export interface Said {
  who: string;
  studies?: { heading: string; names: string[] };
  counts: { count: number; label: string }[];
}

interface Line {
  text: string;
  /** Before the text, in the accent. */
  count?: string;
  size: number;
  weight: number;
  color: string;
  font: string;
  /** The space over it. */
  over: number;
}

function linesOf({ who, studies, counts }: Said): Line[] {
  const plain = { weight: 500, color: INK.text, font: "--font-family" };
  const names = studies?.names ?? [];
  const shown = names.length > MOST_NAMES ? [...names.slice(0, MOST_NAMES - 1), `+${names.length - MOST_NAMES + 1}`] : names;
  return [
    { text: who, size: 64, weight: 600, color: INK.text, font: "--font-family-display", over: 0 },
    ...(studies ? [{ ...plain, text: studies.heading, size: 24, color: INK.muted, over: 36 }] : []),
    ...shown.map((text) => ({ ...plain, text, size: 34, over: 12 })),
    ...counts.map(({ count, label }, i) => ({ ...plain, count: String(count), text: label, size: 34, over: i ? 12 : 36 })),
  ];
}

/** The text, over the drawing. */
export function drawPostcard(canvas: HTMLCanvasElement, said: Said) {
  const look = getComputedStyle(canvas);
  const token = (name: string) => look.getPropertyValue(name).trim();
  const pen = canvas.getContext("2d")!;
  pen.clearRect(0, 0, CARD.width, CARD.height);
  pen.textBaseline = "top";

  const all = linesOf(said);
  const tall = all.reduce((sum, { size, over }) => sum + size + over, 0);
  const scale = Math.min(1, TEXT.height / tall);
  const lines = all.map((line) => ({ ...line, size: line.size * scale, over: line.over * scale }));
  let y = TEXT.y + (TEXT.height - tall * scale) / 2;
  for (const { text, count, size, weight, color, font, over } of lines) {
    y += over;
    const write = (bold: number, px: number) => (pen.font = `${bold} ${px}px ${token(font)}`);
    let x = TEXT.x;
    if (count) {
      write(700, size);
      pen.fillStyle = INK.accent;
      pen.fillText(count, x, y);
      x += pen.measureText(`${count} `).width;
    }
    const room = TEXT.x + TEXT.width - x;
    write(weight, size);
    // A long one is smaller, and past two thirds, cut.
    const fits = Math.max(2 / 3, Math.min(1, room / pen.measureText(text).width));
    write(weight, size * fits);
    let cut = text;
    for (const letters = [...text]; letters.length > 1 && pen.measureText(cut).width > room; cut = `${letters.join("").trimEnd()}…`) letters.pop();
    pen.fillStyle = color;
    pen.fillText(cut, x, y + (size * (1 - fits)) / 2);
    y += size;
  }
}

/** The postcard as it is on the screen: its drawing, and the canvas with the text over it. */
export async function pictureOf(canvas: HTMLCanvasElement, drawing: SVGSVGElement): Promise<Blob> {
  const copy = drawing.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("width", String(CARD.width));
  copy.setAttribute("height", String(CARD.height));
  const image = new Image();
  image.src = dataUri(new XMLSerializer().serializeToString(copy));
  await image.decode();

  const picture = document.createElement("canvas");
  Object.assign(picture, CARD);
  const pen = picture.getContext("2d")!;
  pen.drawImage(image, 0, 0);
  pen.drawImage(canvas, 0, 0);
  return new Promise((resolve, reject) => picture.toBlob((png) => (png ? resolve(png) : reject(new Error("no image"))), "image/png"));
}
