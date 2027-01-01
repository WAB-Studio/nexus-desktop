import addIcon from "@fluentui/svg-icons/icons/add_20_regular.svg?raw";
import subtractIcon from "@fluentui/svg-icons/icons/subtract_20_regular.svg?raw";
import fitIcon from "@fluentui/svg-icons/icons/zoom_fit_20_regular.svg?raw";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { percent } from "../lib/syllabus";

const ZOOM = { least: 0.2, most: 2, step: 1.2 };
const PAN = 60;
const MARGIN = 16;
/** Smaller than this its smallest text, of 11 px, can't be read; a small one opens this much closer, not lost in its box. */
const LEGIBLE = 0.9;
const CLOSE = 1.4;
/** The pointer moves this far before it drags. */
const DRAG = 3;

/** Pan and zoom of a `w` × `h` stage, and what the box that shows it listens to. Hidden and shown again it is where it was:
 * it is fitted when it first shows and when its size changes. `start`: where it opens from when all of it would be too small to read. */
function useViewport(w: number, h: number, start: number) {
  const box = useRef<HTMLDivElement>(null);
  const asFitted = useRef(true);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const fit = useCallback(
    (least = ZOOM.least) => {
      const { clientWidth, clientHeight } = box.current!;
      const k = Math.min(CLOSE, Math.max(least, Math.min((clientWidth - 2 * MARGIN) / w, (clientHeight - 2 * MARGIN) / h)));
      const room = clientWidth - w * k;
      const under = clientHeight - h * k;
      asFitted.current = true;
      setView({ k, x: room > 2 * MARGIN ? room / 2 : Math.max(room - MARGIN, Math.min(MARGIN, MARGIN - start * k)), y: Math.max(MARGIN, Math.min(3 * MARGIN, under / 2)) });
    },
    [w, h, start],
  );
  const fitted = useRef<typeof fit>(null);
  useLayoutEffect(() => {
    if (fitted.current !== fit) fit(LEGIBLE);
    fitted.current = fit;
    // The panel beside it opened, or the window changed: again, unless the person has moved it.
    const resized = new ResizeObserver(() => asFitted.current && fit(LEGIBLE));
    resized.observe(box.current!);
    return () => resized.disconnect();
  }, [fit]);

  const pan = useCallback((x: number, y: number) => {
    asFitted.current &&= !x && !y;
    setView((v) => ({ ...v, x: v.x + x, y: v.y + y }));
  }, []);
  /** By `factor`, with the point (`px`, `py`) of the box still; its middle without one. */
  const zoom = useCallback((factor: number, px?: number, py?: number) => {
    asFitted.current = false;
    const { clientWidth, clientHeight } = box.current!;
    const [cx, cy] = [px ?? clientWidth / 2, py ?? clientHeight / 2];
    setView((v) => {
      const k = Math.min(ZOOM.most, Math.max(ZOOM.least, v.k * factor));
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  }, []);

  // One pointer drags, two pinch. A drag swallows the click it ends on.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);

  // The wheel pans, and zooms with Ctrl (a trackpad's pinch comes so). Not React's: that one can't stop the page's own.
  useEffect(() => {
    const element = box.current!;
    const held = pointers.current;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey)
        zoom(Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) * 0.006), event.clientX - left, event.clientY - top);
      else pan(-event.deltaX, -event.deltaY);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element.removeEventListener("wheel", wheel);
      held.clear();
    };
  }, [pan, zoom]);

  const release = (event: PointerEvent) => void pointers.current.delete(event.pointerId);
  const handlers = {
    onPointerDown: (event: PointerEvent) => {
      // The browser would drag the text selected from outside, not the map.
      getSelection()?.removeAllRanges();
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.current.size === 1) moved.current = false;
    },
    onPointerMove: (event: PointerEvent) => {
      const before = pointers.current.get(event.pointerId);
      if (!before) return;
      // Let go outside, before it was a drag.
      if (!event.buttons) return release(event);
      const [dx, dy] = [event.clientX - before.x, event.clientY - before.y];
      if (!moved.current) {
        if (Math.hypot(dx, dy) < DRAG) return;
        box.current!.setPointerCapture(event.pointerId);
        moved.current = true;
      }
      const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!other) return pan(dx, dy);
      const { left, top } = box.current!.getBoundingClientRect();
      const apart = (at: { x: number; y: number }) => Math.max(1, Math.hypot(at.x - other.x, at.y - other.y));
      zoom(
        apart({ x: event.clientX, y: event.clientY }) / apart(before),
        (event.clientX + other.x) / 2 - left,
        (event.clientY + other.y) / 2 - top,
      );
    },
    onPointerUp: release,
    onPointerCancel: release,
    onClickCapture: (event: MouseEvent) => {
      // A key's click has no detail.
      if (moved.current && event.detail) event.stopPropagation();
      moved.current = false;
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.altKey) return;
      const to = { ArrowLeft: [PAN, 0], ArrowRight: [-PAN, 0], ArrowUp: [0, PAN], ArrowDown: [0, -PAN] }[event.key];
      if (to) pan(to[0], to[1]);
      else if (event.key === "+" || event.key === "=") zoom(ZOOM.step);
      else if (event.key === "-") zoom(1 / ZOOM.step);
      else if (event.key === "0") fit();
      else return;
      event.preventDefault();
    },
    // What the keyboard reaches comes into sight: the box doesn't scroll.
    onFocus: ({ target, currentTarget }: FocusEvent) => {
      if (target === currentTarget || !target.matches(":focus-visible")) return;
      const [at, sight] = [target.getBoundingClientRect(), currentTarget.getBoundingClientRect()];
      const into = (from: number, to: number, least: number, most: number) =>
        Math.max(0, least + MARGIN - from) || Math.min(0, most - MARGIN - to);
      pan(into(at.left, at.right, sight.left, sight.right), into(at.top, at.bottom, sight.top, sight.bottom));
    },
  };
  return { box, view, fit, zoom, handlers };
}

/**
 * A stage of a fixed size that the person moves: it opens fitted, or as small as can be read, at the top. Drag or scroll
 * to pan; pinch, Ctrl and the wheel, its buttons or + − 0 to zoom; the arrows pan. It is scaled with a transform, so its
 * text stays text. `over`: in a corner of the box, out of the stage.
 */
export function Viewport(props: { label: string; w: number; h: number; start: number; over?: ReactNode; children: ReactNode }) {
  const { label, w, h, start, over, children } = props;
  const { t } = useTranslation("home");
  const { box, view, fit, zoom, handlers } = useViewport(w, h, start);
  return (
    <div className="viewport">
      <div ref={box} {...handlers} role="group" tabIndex={0} aria-label={label} className="viewport-box">
        <div className="viewport-stage" style={{ width: w, height: h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          {children}
        </div>
      </div>
      {over && <div className="viewport-over capybara-beside fade">{over}</div>}
      <div className="viewport-zoom">
        <Button className="button button-ghost button-icon" aria-label={t("roadmap.zoomOut")} title={t("roadmap.zoomOut")} onClick={() => zoom(1 / ZOOM.step)}>
          <Icon svg={subtractIcon} />
        </Button>
        <span className="viewport-scale">{percent(view.k)}</span>
        <Button className="button button-ghost button-icon" aria-label={t("roadmap.zoomIn")} title={t("roadmap.zoomIn")} onClick={() => zoom(ZOOM.step)}>
          <Icon svg={addIcon} />
        </Button>
        <Button className="button button-ghost button-icon" aria-label={t("roadmap.fit")} title={t("roadmap.fit")} onClick={() => fit()}>
          <Icon svg={fitIcon} />
        </Button>
      </div>
    </div>
  );
}
