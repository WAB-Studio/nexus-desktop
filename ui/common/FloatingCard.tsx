import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import minimizeIcon from "@fluentui/svg-icons/icons/subtract_16_regular.svg?raw";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import "./FloatingCard.css";
import { Icon } from "./Icon";
import { useCloseRequest } from "./useCloseRequest";
import { usePhone } from "./usePhone";

interface Size {
  w: number;
  h: number;
}
interface Box extends Size {
  x: number;
  y: number;
}

/** What an arrow key moves; with Shift, four times as much. */
const STEP = 16;
const LEAST: Size = { w: 256, h: 128 };
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The cursor of each side and corner, row by row: the middle one is under the card. */
const EDGES = ["nwse", "ns", "nesw", "ew", "", "ew", "nesw", "ns", "nwse"];

/** One way of a box with its start (`side` -1) or its end (1) moved `by`: the other one stays. */
function stretch(at: number, size: number, side: number, by: number, least: number, most: number): [number, number] {
  const next = Math.min(Math.max(size + side * by, least), side < 0 ? at + size : most - at);
  return [side < 0 ? at + size - next : at, next];
}

/** `box` whole inside `area`, smaller if it has to be. */
function within(box: Box, area: Size): Box {
  const w = Math.min(Math.max(box.w, LEAST.w), area.w);
  const h = Math.min(Math.max(box.h, LEAST.h), area.h);
  return { x: Math.max(0, Math.min(box.x, area.w - w)), y: Math.max(0, Math.min(box.y, area.h - h)), w, h };
}

// The cards by when they were last touched: the last one is over the others.
let order: string[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function toFront(id: string) {
  if (order.at(-1) === id) return;
  order = [...order.filter((other) => other !== id), id];
  listeners.forEach((listener) => listener());
}

/**
 * A card over its view for a tool beside the work, whose place and size are kept. It never leaves the box it is placed
 * against (the nearest positioned one: the view, not the window), and one kept from a bigger window is moved in only
 * while it doesn't fit. Its title moves it, dragged or with the arrows, and its edges and corners size it, as a
 * window's: the last corner with the arrows too. Minimized it is an icon at the view's edge, and its content is
 * unmounted. Esc in it closes it: a field inside that uses Esc prevents its default.
 *
 * On a phone it is at the foot of its view, as a keyboard is: as wide as the screen, and the rest of the view over it.
 */
export function FloatingCard(props: {
  /** Its key in localStorage. */
  id: string;
  title: string;
  /** The minimized card: a Fluent icon, `?raw`. */
  icon: string;
  /** Its size the first time it opens, at the bottom right. */
  size: Size;
  /** A new value opens it if it is minimized (another word looked up). */
  reveal?: unknown;
  onClose: () => void;
  children: ReactNode;
}) {
  const { id, title, size, reveal, onClose } = props;
  const { t } = useTranslation();
  const key = `card.${id}`;
  /** Where the person left it, whether or not it fits now. */
  const [kept, setKept] = useState<Box | null>(() => JSON.parse(localStorage.getItem(key) ?? "null"));
  const [area, setArea] = useState<Size | null>(null);
  // `restored`: opened from its icon, whose focus goes to its title.
  const [state, setState] = useState<"open" | "minimized" | "restored">("open");
  const [revealed, setRevealed] = useState(reveal);
  if (revealed !== reveal) {
    setRevealed(reveal);
    if (state === "minimized") setState("open");
  }
  const root = useRef<HTMLDivElement>(null);
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const grabbed = useRef<{ x: number; y: number; box: Box } | null>(null);
  useCloseRequest(usePhone(), onClose);
  const place = useSyncExternalStore(subscribe, () => order.indexOf(id));

  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => {
      // Not rounded, as `clientWidth` is: zoomed, the card would pass the view by less than a pixel.
      const { width: w, height: h } = element.getBoundingClientRect();
      // A hidden view measures nothing.
      if (w && h) setArea({ w, h });
    };
    measure();
    toFront(id);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (element.contains(document.activeElement)) opener?.focus();
    };
  }, [id, opener]);
  useEffect(() => {
    if (kept) localStorage.setItem(key, JSON.stringify(kept));
  }, [key, kept]);

  const corner = area && { x: area.w - size.w - 56, y: area.h - size.h - 24, ...size };
  const box = area ? within(kept ?? corner!, area) : { x: 0, y: 0, ...size };
  const move = (from: Box, dx: number, dy: number) => within({ ...from, x: from.x + dx, y: from.y + dy }, area!);
  const resize = (across: number, down: number) => (from: Box, dx: number, dy: number) => {
    const [x, w] = stretch(from.x, from.w, across, dx, LEAST.w, area!.w);
    const [y, h] = stretch(from.y, from.h, down, dy, LEAST.h, area!.h);
    return within({ x, y, w, h }, area!);
  };

  /** Dragged, or with the arrows. */
  const handle = (change: typeof move) => ({
    "aria-keyshortcuts": "ArrowLeft ArrowRight ArrowUp ArrowDown",
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      grabbed.current = { x: event.clientX, y: event.clientY, box };
    },
    onPointerMove: ({ clientX, clientY }: PointerEvent) => {
      const from = grabbed.current;
      if (from) setKept(change(from.box, clientX - from.x, clientY - from.y));
    },
    onLostPointerCapture: () => {
      grabbed.current = null;
    },
    onKeyDown: (event: KeyboardEvent) => {
      const way = ARROWS[event.key];
      if (!way || event.altKey || event.ctrlKey) return;
      event.preventDefault();
      const step = event.shiftKey ? 4 * STEP : STEP;
      setKept(change(box, way[0] * step, way[1] * step));
    },
  });

  return (
    <div
      ref={root}
      className="floating"
      style={{ zIndex: `calc(var(--z-card) + ${Math.max(0, place)})` }}
      data-action="floating-card"
      onFocus={() => toFront(id)}
      onPointerDown={() => toFront(id)}
    >
      {state === "minimized" ? (
        <Button
          className="floating-icon"
          style={{ top: box.y }}
          aria-label={t("common.card.restore", { title })}
          title={title}
          // Only the person minimizes it, from inside.
          autoFocus
          onClick={() => setState("restored")}
        >
          <Icon svg={props.icon} />
        </Button>
      ) : (
        <section
          role="dialog"
          aria-label={title}
          className="floating-card"
          style={{ "--x": `${box.x}px`, "--y": `${box.y}px`, "--w": `${box.w}px`, "--h": `${box.h}px`, "--own-h": `${size.h}px` } as CSSProperties}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }}
        >
          <div className="floating-head">
            <button type="button" className="floating-title" title={t("common.card.move")} autoFocus={state === "restored"} {...handle(move)}>
              {title}
            </button>
            <Button className="floating-button floating-minimize" aria-label={t("common.card.minimize")} title={t("common.card.minimize")} onClick={() => setState("minimized")}>
              <Icon svg={minimizeIcon} />
            </Button>
            <Button className="floating-button" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}>
              <Icon svg={dismissIcon} />
            </Button>
          </div>
          <div className="floating-body">{props.children}</div>
          <div className="floating-edges">
            {EDGES.map((cursor, place) => {
              const edge = { ...handle(resize((place % 3) - 1, Math.floor(place / 3) - 1)), style: { cursor: `${cursor}-resize` } };
              return place < 8 ? (
                <span key={place} aria-hidden {...edge} />
              ) : (
                <button key={place} type="button" aria-label={t("common.card.resize")} title={t("common.card.resize")} {...edge} />
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
