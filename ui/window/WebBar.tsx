import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  chooseWebTab,
  closeWebTab,
  onWebTab,
  onWebZoom,
  resetWebZoom,
  webTab,
  webZoom,
  type WebTab,
} from "../api/window";
import { Button } from "../common/Button";
import { Icon } from "../common/Icon";

/**
 * The line above an app's website, only while it has something to show: its two tabs when studyAid opened a second
 * one (RF-34), and its zoom with Reset while it isn't at 100 % (RF-63).
 */
export function WebBar({ module }: { module: string }) {
  const { t } = useTranslation();
  // `null` until read.
  const [percent, setPercent] = useState<number | null>(null);
  // `null` without a second tab.
  const [tab, setTab] = useState<WebTab | null>(null);

  useEffect(() => {
    let current = true;
    webZoom(module).then((value) => current && setPercent(value), () => {});
    webTab(module).then((value) => current && setTab(value), () => {});
    const stopZoom = onWebZoom((zoomed, value) => zoomed === module && setPercent(value));
    const stopTab = onWebTab((tabbed, value) => tabbed === module && setTab(value));
    return () => {
      current = false;
      stopZoom.then((unlisten) => unlisten());
      stopTab.then((unlisten) => unlisten());
    };
  }, [module]);

  const zoomed = !!percent && percent !== 100;
  if (!zoomed && !tab) return null;
  const name = t(`${module}.name`, { defaultValue: module });
  const choose = (front: boolean) => chooseWebTab(module, front).catch(() => {});
  const title = tab?.title || t("window.tabUntitled");
  const close = t("window.tabClose", { name: title });
  const closeTab = () => closeWebTab(module).then(() => setTab(null), () => {});
  return (
    <div className="web-bar">
      {tab && (
        <div className="web-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className="web-tab"
            aria-selected={!tab.front}
            onClick={() => choose(false)}
          >
            {name}
          </button>
          {/* The middle click closes the page's tab, as in a browser; its mouse down would start autoscroll. */}
          <span
            className="web-tab web-tab-page"
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && closeTab()}
          >
            <button
              type="button"
              role="tab"
              className="web-tab-title"
              aria-selected={tab.front}
              onClick={() => choose(true)}
            >
              {title}
            </button>
            <Button
              className="web-tab-close"
              aria-label={close}
              title={close}
              onClick={closeTab}
            >
              <Icon svg={dismissIcon} small />
            </Button>
          </span>
        </div>
      )}
      {zoomed && (
        <div className="web-zoom" role="status">
          <span className="mono">{t("window.zoomLevel", { percent })}</span>
          <button type="button" className="link" onClick={() => resetWebZoom(module).catch(() => {})}>
            {t("window.zoomReset")}
          </button>
        </div>
      )}
    </div>
  );
}
