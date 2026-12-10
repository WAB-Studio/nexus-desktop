import { useEffect, useRef } from "react";
import { showWebView } from "../api/window";

/** The area the module's website covers; the website itself is a separate webview drawn on top of it.
 * A new `focus` value gives the website the keyboard again. */
export function WebView({ module, focus }: { module: string; focus: number }) {
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = area.current!;
    const place = (focus: boolean) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      showWebView(module, { x, y, width, height }, focus).catch(() => {});
    };
    place(true);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(element);
    return () => observer.disconnect();
  }, [module, focus]);

  return <div ref={area} className="web-view" />;
}
