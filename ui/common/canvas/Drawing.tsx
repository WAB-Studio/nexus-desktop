import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLasting } from "../code/lasting";
import type { CanvasProps } from "./Canvas";
import "./canvas.css";
import { PiecesBar } from "./PiecesBar";
import { Sheet } from "./Sheet";

export default function Drawing(props: CanvasProps) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [failed, setFailed] = useState<{ error: unknown } | null>(null);
  if (failed) throw failed.error;
  const { t } = useTranslation();
  const named = { ...props, menu: t("common.menu") };
  const latest = useRef(named);
  useLayoutEffect(() => {
    latest.current = named;
  });
  const [host, sheet] = useLasting(
    (element) => new Sheet(element, () => latest.current, setApi, (error) => setFailed({ error })),
  );
  useLayoutEffect(() => sheet?.render());
  useLayoutEffect(() => {
    if (!sheet) return;
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => sheet.render();
    dark.addEventListener("change", follow);
    return () => {
      dark.removeEventListener("change", follow);
      sheet.rest();
    };
  }, [sheet]);
  return (
    <div className="canvas">
      {props.pieces && !props.readOnly && <PiecesBar pieces={props.pieces} api={api} />}
      <nexus-lasting ref={host} />
    </div>
  );
}
