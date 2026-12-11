import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

const STORAGE_KEY = "chat.width";
// One arrow press, in px.
const STEP = 32;

/** The width last chosen; none, or storage unavailable: the token's default. */
export function savedWidth(): number | null {
  try {
    const width = Number(localStorage.getItem(STORAGE_KEY));
    return width > 0 ? width : null;
  } catch {
    return null;
  }
}

/**
 * RF-61: the panel's left edge, dragged or moved with the arrows. The CSS keeps the width between its limits, so the
 * width kept is the one the panel actually took, read back after trying the one asked for.
 */
export function ResizeEdge({
  panel,
  width,
  onResize,
}: {
  panel: RefObject<HTMLElement | null>;
  width: number | null;
  onResize: (width: number) => void;
}) {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState(false);

  const resize = (next: number) => {
    const aside = panel.current;
    if (!aside) return;
    aside.style.setProperty("--chat-width", `${Math.round(next)}px`);
    const taken = Math.round(aside.getBoundingClientRect().width);
    onResize(taken);
    try {
      localStorage.setItem(STORAGE_KEY, String(taken));
    } catch {
      // Not remembered; it still changes now.
    }
  };
  const current = () => panel.current?.getBoundingClientRect().width ?? 0;

  return (
    <div
      className="chat-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("review.width")}
      aria-valuenow={width === null ? undefined : Math.round(width)}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (dragging && panel.current) resize(panel.current.getBoundingClientRect().right - event.clientX);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        resize(current() + (event.key === "ArrowLeft" ? STEP : -STEP));
      }}
    />
  );
}
