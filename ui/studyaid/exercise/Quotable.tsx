import type { ReactNode } from "react";

/** A zone whose selected text the student can ask the tutor about (SelectionBar). `label` is the first part of where a
 * quote comes from («Start here»); the closest heading before the selection, any `h1` to `h6` or `data-quote-heading`,
 * is the second. */
export function Quotable({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div data-quote-label={label} className={className}>
      {children}
    </div>
  );
}
