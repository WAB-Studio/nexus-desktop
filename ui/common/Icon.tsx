import "./common.css";

/** A bundled Fluent icon (an `?raw` SVG import, never outside markup), decorative: the label beside it names it. */
export function Icon({ svg, small = false, className }: { svg: string; small?: boolean; className?: string }) {
  const classes = ["icon", small && "icon-sm", className].filter(Boolean).join(" ");
  return <span className={classes} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;
}
