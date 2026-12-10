import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { showWebView } from "../api/window";

/**
 * The area the module's website covers; the website itself is a separate webview drawn on top of it. A `local` app
 * (studyAid) is started first: this area says so until it covers it, or says why it couldn't. A new `focus` value
 * gives the website the keyboard again.
 */
export function WebView({ module, local, focus }: { module: string; local: boolean; focus: number }) {
  const { t } = useTranslation();
  const area = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const element = area.current!;
    const place = (focus: boolean) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return showWebView(module, { x, y, width, height }, focus);
    };
    place(true).catch((e) => setError(errorCode(e)));
    const observer = new ResizeObserver(() => place(false).catch(() => {}));
    observer.observe(element);
    return () => observer.disconnect();
  }, [module, focus]);

  return (
    <div ref={area} className="web-view">
      {error ? (
        <p className="view view-message">{t([`${module}.errors.${error}`, "window.webFailed"])}</p>
      ) : (
        local && <p className="view view-message">{t(`${module}.starting`)}</p>
      )}
    </div>
  );
}
