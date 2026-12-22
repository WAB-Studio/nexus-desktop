import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useRef, useState } from "react";
import { Button } from "../Button";
import { Icon } from "../Icon";
import { NumberField } from "../NumberField";
import type { CanvasProps } from "./Canvas";
import { addPiece, LOOK } from "./pieces";

const LEAST = 2;
const MOST = 99;

/** `api`: `null` until there is a canvas to put them on. */
export function PiecesBar({ pieces, api }: { pieces: NonNullable<CanvasProps["pieces"]>; api: ExcalidrawImperativeAPI | null }) {
  const [replicas, setReplicas] = useState<number | null>(3);
  const placed = useRef(0);
  return (
    <div role="toolbar" aria-label={pieces.label} className="canvas-pieces">
      {pieces.items.map(({ id, label }) => (
        <span key={id} className="canvas-piece">
          <Button
            className="button button-small"
            disabled={!api}
            title={pieces.add(label)}
            onClick={() => api && addPiece(api, id, label, replicas || LEAST, placed.current++)}
          >
            <Icon svg={LOOK[id].icon} small />
            <span className="canvas-piece-fill" style={{ background: LOOK[id].fill }} aria-hidden />
            {label}
          </Button>
          {id === "replicas" && (
            <NumberField label={pieces.replicas} min={LEAST} max={MOST} value={replicas} onChange={setReplicas} />
          )}
        </span>
      ))}
    </div>
  );
}
