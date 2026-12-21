import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

// Past this many pixels a press becomes a drag, so a plain click still opens the app.
const DRAG_THRESHOLD_PX = 4;

/** `ids` with `id` moved to slot `at` of the list as it was before the move (0…length). */
export function moved(ids: string[], id: string, at: number): string[] {
  const from = ids.indexOf(id);
  const rest = ids.filter((other) => other !== id);
  rest.splice(at > from ? at - 1 : at, 0, id);
  return rest;
}

/** RF-07: drag the items of a column (the apps) or a row (tabs) with plain pointer events, or with Alt and the arrows
 * on a focused one. `onMove` gets the new order. */
export function useReorder(ids: string[], onMove: (order: string[], id: string) => void, axis: "x" | "y" = "y") {
  const along = (event: PointerEvent) => (axis === "x" ? event.clientX : event.clientY);
  const [drop, setDrop] = useState<{ id: string; at: number } | null>(null);
  const press = useRef<{ id: string; from: number } | null>(null);
  const dragged = useRef(false);

  const slot = (list: HTMLElement, to: number) => {
    const items = [...list.querySelectorAll<HTMLElement>("[data-reorder]")];
    const at = items.findIndex((item) => {
      const box = item.getBoundingClientRect();
      return to < (axis === "x" ? box.left + box.width / 2 : box.top + box.height / 2);
    });
    return at === -1 ? items.length : at;
  };

  const move = (id: string, at: number) => {
    const order = moved(ids, id, at);
    if (order.join() !== ids.join()) onMove(order, id);
  };

  const listProps = {
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const start = press.current;
      if (!start) return;
      if (!dragged.current && Math.abs(along(event) - start.from) < DRAG_THRESHOLD_PX) return;
      if (!dragged.current) event.currentTarget.setPointerCapture?.(event.pointerId);
      dragged.current = true;
      setDrop({ id: start.id, at: slot(event.currentTarget, along(event)) });
    },
    onPointerUp: () => {
      if (drop) move(drop.id, drop.at);
      press.current = null;
      setDrop(null);
    },
    onPointerCancel: () => {
      press.current = null;
      dragged.current = false;
      setDrop(null);
    },
    // The click that ends a drag doesn't open the app.
    onClickCapture: (event: MouseEvent) => {
      if (!dragged.current) return;
      dragged.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };

  const itemProps = (id: string) => ({
    "data-reorder": "",
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      press.current = { id, from: along(event) };
      dragged.current = false;
    },
    onKeyDown: (event: KeyboardEvent) => {
      const back = event.key === (axis === "x" ? "ArrowLeft" : "ArrowUp");
      if (!event.altKey || (!back && event.key !== (axis === "x" ? "ArrowRight" : "ArrowDown"))) return;
      // Not the list's own arrows, which only move the focus.
      event.preventDefault();
      event.stopPropagation();
      const from = ids.indexOf(id);
      if (back && from > 0) move(id, from - 1);
      if (!back && from < ids.length - 1) move(id, from + 2);
    },
  });

  // The line shows only where the drop would change something.
  const from = drop ? ids.indexOf(drop.id) : -1;
  const at = drop && drop.at !== from && drop.at !== from + 1 ? drop.at : null;
  const dropAt = (index: number) =>
    at === index ? "before" : at === ids.length && index === ids.length - 1 ? "after" : undefined;

  return { listProps, itemProps, dropAt, dragging: drop?.id };
}
