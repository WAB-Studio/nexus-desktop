import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { onWebLoaded, showWebView } from "../api/window";

// After this long without a first page, the loading state says why it may be slow.
const SLOW_MS = 20_000;

/**
 * The area the module's website covers; the website itself is a separate webview drawn on top of it once its first
 * page loaded (RF-08). Until then this area shows the loading state, and an error line if the page couldn't load.
 * A `local` app (studyAid) is started first. A new `focus` value gives the website the keyboard again.
 */
export function WebView({ module, local, focus }: { module: string; local: boolean; focus: number }) {
  const { t } = useTranslation();
  const area = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  // `null` while the first page loads.
  const [loaded, setLoaded] = useState<boolean | null>(null);
  // "Try again" asks for the website once more; the core loads a failed one again.
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const element = area.current!;
    // A load event or resize arriving after another app was chosen must not bring this website back over it.
    let current = true;
    const place = async (focus: boolean) => {
      if (!current) return;
      const { x, y, width, height } = element.getBoundingClientRect();
      return showWebView(module, { x, y, width, height }, focus).then(setLoaded);
    };
    setError(null);
    setLoaded(null);
    setSlow(false);
    const slowTimer = window.setTimeout(() => setSlow(true), SLOW_MS);
    place(true).catch((e) => setError(errorCode(e)));
    const replace = () => place(false).catch(() => {});
    // The window's size and its display's scale both change the bounds.
    const observer = new ResizeObserver(replace);
    observer.observe(element);
    window.addEventListener("resize", replace);
    const stop = onWebLoaded((loadedModule, ok) => {
      if (loadedModule !== module) return;
      if (!current) return;
      setLoaded(ok);
      // Shown now that it has a page.
      if (ok) place(true).catch((e) => setError(errorCode(e)));
    });
    return () => {
      current = false;
      window.clearTimeout(slowTimer);
      observer.disconnect();
      window.removeEventListener("resize", replace);
      stop.then((unlisten) => unlisten());
    };
  }, [module, focus, attempt]);

  const name = t(`${module}.name`, { defaultValue: module });
  return (
    <div ref={area} className="web-view">
      {error || loaded === false ? (
        <div className="web-state" role="alert">
          <span>
            {error ? t([`${module}.errors.${error}`, "window.webFailed"]) : t("window.webNotLoaded", { name })}
          </span>
          <button type="button" className="row-button" onClick={() => setAttempt((count) => count + 1)}>
            {t("window.webRetry")}
          </button>
        </div>
      ) : (
        loaded === null && (
          <div className="web-state" role="status">
            <span className="spinner" aria-hidden />
            {local ? t(`${module}.starting`) : t("window.webLoading", { name })}
            {slow && !local && <p>{t("window.webSlow")}</p>}
          </div>
        )
      )}
    </div>
  );
}
