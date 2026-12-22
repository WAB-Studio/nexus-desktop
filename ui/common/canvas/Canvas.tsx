import { lazy, Suspense } from "react";
import { Skeleton } from "../Skeleton";
import { keepLettersIn } from "./letters";

/** What a system's diagram is made of; `replicas` is a stack of servers with its number. */
export type PieceId =
  | "client"
  | "cdn"
  | "loadBalancer"
  | "server"
  | "replicas"
  | "cache"
  | "queue"
  | "database"
  | "storage";

export interface CanvasProps {
  /** Its accessible name. */
  label: string;
  /** The drawing as its file keeps it; empty, nothing drawn. Give back what `onChange` gave, or leave this as it was: any
   * other one later replaces what is on the canvas, as a change one can undo. */
  scene: string;
  /** At every finished change: a stroke when the pointer lifts, a text letter by letter. */
  onChange?: (scene: string) => void;
  readOnly?: boolean;
  /** Of Excalidraw's own menus: `es`. */
  language: string;
  /** Offered in a bar over the canvas: a press puts one in the middle, already selected. */
  pieces?: {
    label: string;
    /** `Add {{piece}}`. */
    add: (piece: string) => string;
    /** Of the box with how many servers a stack has. */
    replicas: string;
    items: { id: PieceId; label: string }[];
  };
}

function load<T>(module: () => Promise<T>) {
  keepLettersIn();
  return module();
}

const Drawing = lazy(() => load(() => import("./Drawing")));

/** The app's drawing canvas. Excalidraw loads when the first one shows. */
export const Canvas = (props: CanvasProps) => (
  <Suspense fallback={<Skeleton shape="cards" count={1} />}>
    <Drawing {...props} />
  </Suspense>
);

/** The drawing as a PNG, light on white whatever the theme; `null` with nothing drawn. It needs no canvas on screen. */
export const canvasImage = (scene: string) => load(() => import("./scene")).then(({ image }) => image(scene));
