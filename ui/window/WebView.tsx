import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { hideWebViews, onWebLoaded, showWebView } from "../api/window";
import { useTestMcp } from "../testing/useTestMcp";
import { logoFor } from "./icons";
import { WebZoom } from "./WebZoom";
import "./web.css";

// After this long without a first page, the loading state says why it may be slow.
const SLOW_MS = 20_000;

// The mounted view's placing, for a show that the core finishes after its view was left.
let live: ((focus: boolean) => Promise<void>) | null = null;

/**
 * The area the module's website covers; the website itself is a separate webview drawn on top of it once its first
 * page loaded (RF-08). Until then this area shows the loading state, and an error line if the page couldn't load.
 * A `local` app (studyAid) is started first. A new `focus` value gives the website the keyboard again.
 * While the test MCP is on no website shows: they hold the person's real data (RNF-07).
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
  const testing = useTestMcp()?.on ?? false;

  useEffect(() => {
    if (testing) {
      hideWebViews().catch(() => {});
      return;
    }
    const element = area.current!;
    // A load event or resize arriving after another app was chosen must not bring this website back over it.
    let current = true;
    // Whether the website is on screen: a later page of it is placed again without taking the keyboard.
    let shown = false;
    const place = async (focus: boolean) => {
      if (!current) return;
      const { x, y, width, height } = element.getBoundingClientRect();
      const scale = window.devicePixelRatio;
      const bounds = { x: x * scale, y: y * scale, width: width * scale, height: height * scale };
      const placed = await showWebView(module, bounds, focus);
      if (current) {
        shown = placed === true;
        return setLoaded(placed);
      }
      // Left meanwhile: the website it showed must not stay over what is on screen now.
      await (live ? live(false) : hideWebViews());
    };
    live = place;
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
      // Shown now that it has a page; the loading state stays until it is placed, so the area never shows blank.
      if (ok) place(!shown).catch((e) => setError(errorCode(e)));
      else setLoaded(false);
    });
    return () => {
      current = false;
      if (live === place) live = null;
      window.clearTimeout(slowTimer);
      observer.disconnect();
      window.removeEventListener("resize", replace);
      stop.then((unlisten) => unlisten());
    };
  }, [module, focus, attempt, testing]);

  const name = t(`${module}.name`, { defaultValue: module });
  const logo = logoFor(module);
  return (
    <div className="web-view">
      <WebZoom module={module} />
      <div ref={area} className="web-area">
        {testing ? (
          <div className="web-state" role="status">
            {t("window.webHiddenTesting")}
          </div>
        ) : error || loaded === false ? (
          <div className="web-state" role="alert">
            {logo && <img className="web-logo web-logo-failed" src={logo} alt="" />}
            <h2 className="web-title">{t("window.webNotLoadedTitle", { name })}</h2>
            <p className="web-hint">
              {error ? t([`${module}.errors.${error}`, "window.webFailed"]) : t("window.webNotLoaded")}
            </p>
            <button type="button" className="button button-primary" onClick={() => setAttempt((count) => count + 1)}>
              {t("window.webRetry")}
            </button>
          </div>
        ) : (
          loaded === null && (
            <div className="web-state" role="status">
              {logo && <img className="web-logo" src={logo} alt="" />}
              <h2 className="web-title">{t("window.webLoading", { name })}</h2>
              <span className="web-progress" aria-hidden />
              {local ? (
                <p className="web-hint web-hint-small">{t(`${module}.starting`)}</p>
              ) : (
                slow && <p className="web-hint web-hint-small">{t("window.webSlow")}</p>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}
