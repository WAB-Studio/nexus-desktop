import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * What opens from a control: `list`, inside `root` with its button, shown over everything whatever clips or covers their
 * place (the browser's top layer; `.popup` puts it beside `root`, on the side where it fits). A press outside `root`
 * closes it. Where a style sheet leaves it in the flow (the bar, whose window is as tall as its content) it stays there.
 */
export function usePopup(open: boolean, close: () => void, root: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>) {
  const closing = useRef(close);
  closing.current = close;
  useLayoutEffect(() => {
    const element = list.current;
    if (!open || !element) return;
    const inTheFlow = getComputedStyle(element).position === "static";
    if (!inTheFlow) {
      element.popover = "manual";
      // jsdom has none.
      element.showPopover?.({ source: root.current! });
    }
    const away = (event: MouseEvent) => root.current?.contains(event.target as Node) || closing.current();
    document.addEventListener("mousedown", away);
    return () => {
      document.removeEventListener("mousedown", away);
      if (!inTheFlow) element.hidePopover?.();
    };
  }, [open, root, list]);
}
