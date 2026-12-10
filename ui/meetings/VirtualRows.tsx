import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, type ReactNode, type RefObject } from "react";

interface Props {
  count: number;
  /** The view that scrolls; the rows may sit anywhere below its top. */
  scroller: RefObject<HTMLElement | null>;
  /** A row's usual height, before it is measured. */
  estimate: number;
  label?: string;
  row: (index: number) => ReactNode;
}

/** Only the rows on screen are in the page, each measured as it renders: long lists and transcripts stay fast. */
export function VirtualRows({ count, scroller, estimate, label, row }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const top = () => {
    const [view, rows] = [scroller.current, list.current];
    if (!view || !rows) return 0;
    return rows.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
  };
  const virtual = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => estimate,
    overscan: 8,
    scrollMargin: top(),
    // Before the first layout (and in jsdom) there is no size yet: assume a window's worth of rows.
    initialRect: { width: 0, height: estimate * 12 },
  });
  const margin = virtual.options.scrollMargin;

  return (
    <div ref={list} className="virtual-rows" role="list" aria-label={label} style={{ height: virtual.getTotalSize() }}>
      {virtual.getVirtualItems().map((item) => (
        <div
          key={item.key}
          ref={virtual.measureElement}
          data-index={item.index}
          role="listitem"
          className="virtual-row"
          style={{ transform: `translateY(${item.start - margin}px)` }}
        >
          {row(item.index)}
        </div>
      ))}
    </div>
  );
}
