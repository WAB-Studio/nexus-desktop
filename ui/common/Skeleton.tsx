import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import "./common.css";
import { useOpening } from "./Opening";

/** A load quicker than this shows nothing, so the skeleton doesn't flash. */
export const SKELETON_DELAY_MS = 150;

/**
 * The shape of what is loading, shown while a page's first read is on its way: `rows` like a list's (logo and two
 * lines), `cards` like a grid of panels, `lines` like a paragraph. Render it only while there is no data yet. In a screen
 * that is opening, the screen's own shows instead (`Opening`).
 */
export function Skeleton({ shape = "rows", count = 3 }: { shape?: "rows" | "cards" | "lines"; count?: number }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (useOpening(true) || !shown) return null;
  return (
    <div className={`skeleton-${shape}`} role="status" aria-busy="true" aria-label={t("common.loading")}>
      {Array.from({ length: count }, (_, index) =>
        shape === "lines" ? (
          <span key={index} className="skeleton skeleton-line" />
        ) : (
          <div key={index} className={shape === "rows" ? "skeleton-row" : "skeleton-card"}>
            {shape === "rows" && <span className="skeleton skeleton-dot" />}
            <span className="skeleton-text">
              <span className="skeleton skeleton-line" />
              <span className="skeleton skeleton-line skeleton-short" />
            </span>
          </div>
        ),
      )}
    </div>
  );
}
