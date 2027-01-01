// The postcard's image. It is drawn here and goes only where the student copies or saves it.
import { dataUri } from "../curriculum/CourseLogo";

const WIDTH = 1200;
const HEIGHT = 630;
/** The text's column, at the capybara's right. */
const TEXT = { x: 620, width: 510 };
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
  const plain = { weight: 500, color: "--color-text", font: "--font-family" };
  const names = studies?.names ?? [];
  const shown = names.length > MOST_NAMES ? [...names.slice(0, MOST_NAMES - 1), `+${names.length - MOST_NAMES + 1}`] : names;
  return [
    { text: who, size: 64, weight: 600, color: "--color-text", font: "--font-family-display", over: 0 },
    ...(studies ? [{ ...plain, text: studies.heading, size: 24, color: "--color-text-muted", over: 36 }] : []),
    ...shown.map((text) => ({ ...plain, text, size: 34, over: 12 })),
    ...counts.map(({ count, label }, i) => ({ ...plain, count: String(count), text: label, size: 34, over: i ? 12 : 36 })),
  ];
}

/** All but the capybara, which is over the canvas on the screen. */
export function drawPostcard(canvas: HTMLCanvasElement, said: Said) {
  Object.assign(canvas, { width: WIDTH, height: HEIGHT });
  const look = getComputedStyle(canvas);
  const token = (name: string) => look.getPropertyValue(name).trim();
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = token("--color-tint-calm");
  pen.fillRect(0, 0, WIDTH, HEIGHT);
  pen.textBaseline = "top";

  const lines = linesOf(said);
  let y = (HEIGHT - lines.reduce((sum, { size, over }) => sum + size + over, 0)) / 2;
  for (const { text, count, size, weight, color, font, over } of lines) {
    y += over;
    const write = (bold: number, px: number) => (pen.font = `${bold} ${px}px ${token(font)}`);
    let x = TEXT.x;
    if (count) {
      write(700, size);
      pen.fillStyle = token("--color-accent");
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
    pen.fillStyle = token(color);
    pen.fillText(cut, x, y + (size * (1 - fits)) / 2);
    y += size;
  }
}

/** What a stylesheet may say of a drawing, which its copy has to say itself. */
const DRAWN = ["fill", "stroke", "stroke-width", "stroke-linecap", "opacity"];

/** The postcard as it is on the screen: the canvas, and `animal` where it is over it. */
export async function pictureOf(canvas: HTMLCanvasElement, animal: SVGSVGElement): Promise<Blob> {
  const [whole, place] = [canvas.getBoundingClientRect(), animal.getBoundingClientRect()];
  const scale = WIDTH / whole.width;
  const [width, height] = [place.width * scale, place.height * scale];
  const copy = animal.cloneNode(true) as SVGSVGElement;
  const parts = [copy, ...copy.querySelectorAll<SVGElement>("*")];
  [animal, ...animal.querySelectorAll("*")].forEach((part, i) => {
    const look = getComputedStyle(part);
    for (const name of DRAWN) parts[i]!.style.setProperty(name, look.getPropertyValue(name));
  });
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  const image = new Image();
  image.src = dataUri(new XMLSerializer().serializeToString(copy));
  await image.decode();

  const picture = document.createElement("canvas");
  Object.assign(picture, { width: WIDTH, height: HEIGHT });
  const pen = picture.getContext("2d")!;
  pen.drawImage(canvas, 0, 0);
  pen.drawImage(image, (place.left - whole.left) * scale, (place.top - whole.top) * scale, width, height);
  return new Promise((resolve, reject) => picture.toBlob((png) => (png ? resolve(png) : reject(new Error("no image"))), "image/png"));
}
