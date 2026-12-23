import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Closer to its end than this, it is at it. */
const NEAR = 24;

/** What was printed. It stays at its end while more comes, unless the student went up to read. */
export function Log(props: { label: string; text: string; shown: boolean; onClick?: () => void; children?: ReactNode }) {
  const { label, text, shown, onClick, children } = props;
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    // Hidden, it has no height to scroll.
    if (shown && atEnd.current) box.current!.scrollTop = box.current!.scrollHeight;
  }, [text, shown]);
  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      tabIndex={0}
      className="log mono"
      onClick={onClick}
      onScroll={({ currentTarget: { scrollTop, clientHeight, scrollHeight } }) => {
        if (clientHeight) atEnd.current = scrollHeight - scrollTop - clientHeight < NEAR;
      }}
    >
      <pre>{text}</pre>
      {children}
    </div>
  );
}
