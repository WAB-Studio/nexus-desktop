import type { ComponentProps, CSSProperties } from "react";
import "./TextBox.css";

/** The narrowest a box that fits its answer gets: a one-digit answer still has room to type. */
const LEAST_CHARS = 6;

interface Fit {
  /** As wide as its text, from the length the answer is expected to have (0 if it isn't known) to its container's width. */
  fit?: number;
}

const look = ({ fit, className, ...more }: Fit & { className?: string; grow?: boolean }) =>
  ["text-box", fit !== undefined && "text-box-fit", more.grow && "text-box-grow", className].filter(Boolean).join(" ");
const chars = (fit = 0) => ({ "--chars": Math.max(fit, LEAST_CHARS) });

/** A text box of several lines. `grow`: as tall as its text, from `rows` up to a third of the window or so. */
export function TextBox({ fit, grow, className, style, ...rest }: ComponentProps<"textarea"> & Fit & { grow?: boolean }) {
  return (
    <textarea
      rows={3}
      {...rest}
      className={look({ fit, grow, className })}
      style={{ ...style, ...chars(fit), "--rows": rest.rows ?? 3 } as CSSProperties}
    />
  );
}

/** A text box of one line. */
export function TextField({ fit, className, style, ...rest }: ComponentProps<"input"> & Fit) {
  return <input {...rest} className={look({ fit, className })} style={{ ...style, ...chars(fit) } as CSSProperties} />;
}
