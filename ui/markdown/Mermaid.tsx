import type { MermaidConfig } from "mermaid";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../common/Dialog";
import { DiagramViewer } from "./DiagramViewer";

type Mermaid = (typeof import("mermaid"))["default"];

let loading: Promise<Mermaid> | undefined;
const load = () => (loading ??= import("mermaid").then((module) => module.default));

const dark = () => window.matchMedia("(prefers-color-scheme: dark)");
const followDark = (onChange: () => void) => {
  const query = dark();
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** Mermaid's variables that take a token; the rest (a pie's slices, a timeline's sections) are its own theme's. It reads
 * no `var()` and no `color-mix()`: only tokens written as a colour. */
const TOKENS: Record<string, string[]> = {
  "--color-surface": ["background", "edgeLabelBackground", "compositeBackground", "rowOdd"],
  "--color-layer": ["clusterBkg", "rowEven"],
  "--color-control-hover": ["primaryColor", "mainBkg", "actorBkg", "labelBoxBkgColor", "activationBkgColor"],
  "--color-control-border": ["clusterBorder"],
  "--color-text": [
    ...["primaryTextColor", "textColor", "text", "titleColor", "nodeTextColor", "actorTextColor", "signalTextColor"],
    ...["labelTextColor", "loopTextColor", "noteTextColor"],
  ],
  "--color-text-muted": ["lineColor", "arrowheadColor", "signalColor", "transitionColor"],
  "--color-text-faint": [
    ...["primaryBorderColor", "border1", "nodeBorder", "actorBorder", "actorLineColor", "labelBoxBorderColor"],
    ...["activationBorderColor", "stateBorder"],
  ],
  "--color-warning-tint": ["noteBkgColor"],
  "--color-warning": ["noteBorderColor"],
  "--font-family": ["fontFamily"],
};

/** Each drawing has an id of its own: Mermaid takes one with the same id off the page, and a hidden view's is drawn again
 * when it is back. */
let drawings = 0;

async function draw(code: string, place: Element) {
  const mermaid = await load();
  const style = getComputedStyle(place);
  const theme: MermaidConfig = {
    theme: dark().matches ? "dark" : "neutral",
    themeVariables: Object.fromEntries(
      Object.entries(TOKENS).flatMap(([token, names]) => names.map((name) => [name, style.getPropertyValue(token).trim()])),
    ),
  };
  // Its configuration is global: set before each drawing.
  mermaid.initialize({ ...theme, startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true });
  return mermaid.render(`mermaid-${++drawings}`, code);
}

/**
 * A ```mermaid block as a diagram as wide as its column; a click opens it full screen. While it is drawn, and if its code
 * has an error (or is still being written), the code shows: `code.language-mermaid` is there until the diagram is.
 */
export function Mermaid({ code }: { code: string }) {
  // studyAid's texts: no other view draws diagrams.
  const { t } = useTranslation("settings");
  const place = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const isDark = useSyncExternalStore(followDark, () => dark().matches);

  useEffect(() => {
    let current = true;
    draw(code, place.current!).then(
      (drawn) => current && setSvg(drawn.svg),
      () => current && setSvg(null),
    );
    return () => {
      current = false;
    };
  }, [code, isDark]);

  return (
    <div ref={place} className="mermaid-diagram">
      {svg === null ? (
        <pre>
          <code className="language-mermaid">{code}</code>
        </pre>
      ) : (
        <>
          <div className="mermaid-drawing" dangerouslySetInnerHTML={{ __html: svg }} />
          {/* Over it, not around it: what the diagram says is read on its own. */}
          <button type="button" className="mermaid-open" title={t("diagram.openFull")} aria-label={t("diagram.openFullLabel")} onClick={() => setOpen(true)} />
        </>
      )}
      {open && svg !== null && (
        <Dialog title={t("diagram.title")} size="full" onClose={() => setOpen(false)}>
          <DiagramViewer svg={svg} />
        </Dialog>
      )}
    </div>
  );
}
