import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { onWebLoaded, showWebView } from "../api/window";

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
      observer.disconnect();
      window.removeEventListener("resize", replace);
      stop.then((unlisten) => unlisten());
    };
  }, [module, focus]);

  const name = t(`${module}.name`, { defaultValue: module });
  return (
    <div ref={area} className="web-view">
      {error ? (
        <p className="view view-message" role="alert">
          {t([`${module}.errors.${error}`, "window.webFailed"])}
        </p>
      ) : loaded === false ? (
        <p className="view view-message" role="alert">
          {t("window.webNotLoaded", { name })}
        </p>
      ) : (
        loaded === null && (
          <div className="web-loading" role="status">
            <span className="spinner" aria-hidden />
            {local ? t(`${module}.starting`) : t("window.webLoading", { name })}
          </div>
        )
      )}
    </div>
  );
}
