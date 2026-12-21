import zoomInIcon from "@fluentui/svg-icons/icons/add_20_regular.svg?raw";
import zoomOutIcon from "@fluentui/svg-icons/icons/subtract_20_regular.svg?raw";
import fitIcon from "@fluentui/svg-icons/icons/zoom_fit_20_regular.svg?raw";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../common/Button";
import { Icon } from "../common/Icon";

interface View {
  scale: number;
  x: number;
  y: number;
}

const MIN = 0.2;
const MAX = 6;
const STEP = 1.25;
const PAN = 60;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [PAN, 0],
  ArrowRight: [-PAN, 0],
  ArrowUp: [0, PAN],
  ArrowDown: [0, -PAN],
};

/** A drawing that fills its parent, with zoom (wheel, buttons, `+` `−` `0`) and moving (drag, arrows). */
export function DiagramViewer({ svg }: { svg: string }) {
  const { t, i18n } = useTranslation("settings");
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });

  const move = (x: number, y: number) => setView((view) => ({ ...view, x: view.x + x, y: view.y + y }));

  /** Around (px, py) in the box, its middle by default. */
  const zoom = useCallback((factor: number, px?: number, py?: number) => {
    const x = px ?? box.current!.clientWidth / 2;
    const y = py ?? box.current!.clientHeight / 2;
    setView((view) => {
      const scale = Math.min(MAX, Math.max(MIN, view.scale * factor));
      const by = scale / view.scale;
      return { scale, x: x - (x - view.x) * by, y: y - (y - view.y) * by };
    });
  }, []);

  const fit = useCallback(() => {
    const { clientWidth: width, clientHeight: height } = box.current!;
    // The svg, not its wrapper: it is as wide as the box only up to its natural width (mermaid's max-width).
    const drawn = content.current!.querySelector("svg");
    if (!drawn?.clientWidth || !drawn.clientHeight) return;
    const fits = Math.min(width / drawn.clientWidth, height / drawn.clientHeight, 2) * 0.95;
    const scale = Math.min(MAX, Math.max(MIN, fits));
    setView({ scale, x: (width - drawn.clientWidth * scale) / 2, y: (height - drawn.clientHeight * scale) / 2 });
  }, []);

  // The dialog around it opens after its content is there: it fits once the box has its size, and with each other one.
  useEffect(() => {
    const observer = new ResizeObserver(fit);
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [fit, svg]);

  // React's own wheel listener is passive, and this one must keep the page still.
  useEffect(() => {
    const element = box.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      zoom(Math.exp(-event.deltaY * 0.0015), event.clientX - left, event.clientY - top);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoom]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (ARROWS[event.key]) move(...ARROWS[event.key]);
    else if (event.key === "+" || event.key === "=") zoom(STEP);
    else if (event.key === "-") zoom(1 / STEP);
    else if (event.key === "0") fit();
    else return;
    event.preventDefault();
  };

  return (
    <div className="diagram-viewer">
      <div
        ref={box}
        className="diagram-box"
        role="group"
        aria-label={t("diagram.title")}
        aria-description={t("diagram.help")}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          move(event.clientX - drag.current.x, event.clientY - drag.current.y);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div
          ref={content}
          className="diagram-content"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
      <div className="diagram-tools">
        <Button className="button button-small button-icon" aria-label={t("diagram.zoomOut")} onClick={() => zoom(1 / STEP)}>
          <Icon svg={zoomOutIcon} />
        </Button>
        <span className="diagram-scale mono">
          {new Intl.NumberFormat(i18n.language, { style: "percent" }).format(view.scale)}
        </span>
        <Button className="button button-small button-icon" aria-label={t("diagram.zoomIn")} onClick={() => zoom(STEP)}>
          <Icon svg={zoomInIcon} />
        </Button>
        <Button className="button button-small button-icon" aria-label={t("diagram.fit")} onClick={fit}>
          <Icon svg={fitIcon} />
        </Button>
      </div>
    </div>
  );
}
