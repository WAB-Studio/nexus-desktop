import { useEffect, useRef, useState, type HTMLAttributes } from "react";

/** A block that scrolls sideways when it is wider than its column (code, a table): then the keyboard reaches it, and its
 * arrows move it. */
export function Wide({ as: Tag, ...rest }: HTMLAttributes<HTMLElement> & { as: "div" | "pre" }) {
  const box = useRef<HTMLDivElement & HTMLPreElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = box.current!;
    const resized = new ResizeObserver(() => setScrolls(element.scrollWidth > element.clientWidth));
    resized.observe(element);
    for (const child of element.children) resized.observe(child);
    return () => resized.disconnect();
  }, []);
  return <Tag {...rest} ref={box} tabIndex={scrolls ? 0 : undefined} />;
}
