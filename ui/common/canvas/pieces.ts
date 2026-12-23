import cacheIcon from "@fluentui/svg-icons/icons/flash_24_regular.svg?raw";
import databaseIcon from "@fluentui/svg-icons/icons/database_24_regular.svg?raw";
import cdnIcon from "@fluentui/svg-icons/icons/globe_24_regular.svg?raw";
import storageIcon from "@fluentui/svg-icons/icons/hard_drive_24_regular.svg?raw";
import queueIcon from "@fluentui/svg-icons/icons/mail_multiple_24_regular.svg?raw";
import clientIcon from "@fluentui/svg-icons/icons/phone_laptop_24_regular.svg?raw";
import balancerIcon from "@fluentui/svg-icons/icons/scales_24_regular.svg?raw";
import serverIcon from "@fluentui/svg-icons/icons/server_24_regular.svg?raw";
import { CaptureUpdateAction, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { PieceId } from "./Canvas";

/** Each piece's icon and fill. The colours are the drawing's own (Excalidraw's light palette), not the app's: they are
 * saved in it and the picture of it is always light. */
export const LOOK: Record<PieceId, { icon: string; fill: string }> = {
  client: { icon: clientIcon, fill: "#e9ecef" },
  cdn: { icon: cdnIcon, fill: "#99e9f2" },
  loadBalancer: { icon: balancerIcon, fill: "#ffc9c9" },
  server: { icon: serverIcon, fill: "#a5d8ff" },
  replicas: { icon: serverIcon, fill: "#a5d8ff" },
  cache: { icon: cacheIcon, fill: "#ffec99" },
  queue: { icon: queueIcon, fill: "#eebefa" },
  database: { icon: databaseIcon, fill: "#b2f2bb" },
  storage: { icon: storageIcon, fill: "#d0bfff" },
};
const STROKE = "#1e1e1e";

const W = 160;
const H = 84;
const ICON = 30;
/** How far each server is behind the one before it in a stack. */
const STACK = 10;
/** The places new pieces take, with room for arrows between them. */
const COLUMNS = 4;
const ROWS = 3;
const GAP = 70;

const fileOf = (id: PieceId) => `piece-${id}` as FileId;

/** The icon as an image of the drawing, one for every copy of a piece. */
const iconFile = (id: PieceId): BinaryFileData => ({
  id: fileOf(id),
  mimeType: "image/svg+xml",
  dataURL: `data:image/svg+xml;base64,${btoa(LOOK[id].icon.replace("<svg ", `<svg fill="${STROKE}" `))}` as BinaryFileData["dataURL"],
  created: Date.now(),
});

/** A piece's shapes at (x, y), in one group: its box with the name in it, the icon and, of replicas, the stack and how
 * many. Name and number are texts of the drawing: a double click edits them. */
function shapes(id: PieceId, label: string, x: number, y: number, replicas: number): ExcalidrawElementSkeleton[] {
  const groupIds = [`piece-${crypto.randomUUID()}`];
  const box = {
    type: "rectangle" as const,
    width: W,
    height: H,
    strokeColor: STROKE,
    backgroundColor: LOOK[id].fill,
    fillStyle: "solid" as const,
    roundness: { type: 3 as const },
    groupIds,
  };
  const stack = id === "replicas" ? [2, 1] : [];
  return [
    ...stack.map((i) => ({ ...box, x: x + i * STACK, y: y - i * STACK })),
    { ...box, x, y, label: { text: label, fontSize: 16, verticalAlign: "bottom" } },
    { type: "image", x: x + (W - ICON) / 2, y: y + 10, width: ICON, height: ICON, fileId: fileOf(id), status: "saved", groupIds },
    ...stack.slice(1).map(() => ({
      type: "text" as const,
      x: x + W - 44,
      y: y + 8,
      text: `×${replicas}`,
      fontSize: 18,
      strokeColor: STROKE,
      groupIds,
    })),
  ];
}

/** Puts a piece in the `placed`-th place of a grid round the middle of the view, selected, as one step to undo. */
export function addPiece(api: ExcalidrawImperativeAPI, id: PieceId, label: string, replicas: number, placed: number) {
  const { scrollX, scrollY, width, height, zoom } = api.getAppState();
  // Only as many as the view shows whole, or a narrow one would hide the first.
  const fit = (most: number, room: number, each: number) => Math.max(1, Math.min(most, Math.floor(room / zoom.value / (each + GAP))));
  const columns = fit(COLUMNS, width, W);
  const rows = fit(ROWS, height, H);
  const slot = placed % (columns * rows);
  const x = -scrollX + width / 2 / zoom.value + ((slot % columns) - columns / 2) * (W + GAP);
  const y = -scrollY + height / 2 / zoom.value + (Math.floor(slot / columns) - rows / 2) * (H + GAP);
  if (!api.getFiles()[fileOf(id)]) api.addFiles([iconFile(id)]);
  const created = convertToExcalidrawElements(shapes(id, label, x, y, replicas));
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...created],
    appState: {
      selectedElementIds: Object.fromEntries(created.map((element) => [element.id, true as const])),
      selectedGroupIds: { [created[0].groupIds[0]]: true },
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}
