import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { onWebZoom, resetWebZoom, webZoom } from "../api/window";

/** RF-63: while the app's website isn't at 100 %, a line above it with its zoom and Reset. */
export function WebZoom({ module }: { module: string }) {
  const { t } = useTranslation();
  // `null` until read.
  const [percent, setPercent] = useState<number | null>(null);

  useEffect(() => {
    let current = true;
    webZoom(module).then((value) => current && setPercent(value), () => {});
    const stop = onWebZoom((zoomed, value) => zoomed === module && setPercent(value));
    return () => {
      current = false;
      stop.then((unlisten) => unlisten());
    };
  }, [module]);

  if (!percent || percent === 100) return null;
  return (
    <div className="web-zoom" role="status">
      <span className="mono">{t("window.zoomLevel", { percent })}</span>
      <button type="button" className="link" onClick={() => resetWebZoom(module).catch(() => {})}>
        {t("window.zoomReset")}
      </button>
    </div>
  );
}
