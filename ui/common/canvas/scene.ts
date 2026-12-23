import { exportToBlob, getNonDeletedElements, hashElementsVersion, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";

interface Scene {
  elements?: ExcalidrawElement[];
  files?: BinaryFiles;
}

/** A drawing's file. One that can't be read throws: drawing over it would lose it. */
export function read(text: string) {
  const { elements, files }: Scene = text.trim() ? JSON.parse(text) : {};
  return { elements: restoreElements(elements, null, { repairBindings: true }), files: files ?? {} };
}

// A pasted image is megabytes and never changes: written once, not at every stroke.
const written = new WeakMap<BinaryFileData, string>();
function writeFile(file: BinaryFileData) {
  const text = written.get(file) ?? JSON.stringify(file);
  written.set(file, text);
  return text;
}

/** What the drawing's file says: what is drawn, and the images still in it. */
export function write(all: readonly ExcalidrawElement[], files: BinaryFiles) {
  const elements = getNonDeletedElements(all);
  const used = new Set(elements.flatMap((element) => (element.type === "image" && element.fileId) || []));
  const images = [...used].flatMap((id) => (files[id] ? [`${JSON.stringify(id)}:${writeFile(files[id])}`] : []));
  return `{"type":"excalidraw","version":2,"elements":${JSON.stringify(elements)},"files":{${images.join()}}}`;
}

/** Tells a drawing from what it was: the elements carry a mark that each change renews, and an image arrives late. */
export const versionOf = (elements: readonly ExcalidrawElement[], files: BinaryFiles) =>
  `${hashElementsVersion(elements)} ${Object.keys(files).length}`;

export async function image(text: string) {
  const { elements, files } = read(text);
  const drawn = getNonDeletedElements(elements);
  if (drawn.length === 0) return null;
  const appState = { exportBackground: true, exportWithDarkMode: false, viewBackgroundColor: "#ffffff" };
  return exportToBlob({ elements: drawn, files, mimeType: "image/png", appState });
}
