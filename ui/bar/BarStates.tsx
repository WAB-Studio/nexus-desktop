import { useTranslation } from "react-i18next";
import check from "@fluentui/svg-icons/icons/checkmark_20_regular.svg?raw";
import mic from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import noClaude from "@fluentui/svg-icons/icons/plug_disconnected_20_regular.svg?raw";
import offline from "@fluentui/svg-icons/icons/wifi_off_20_regular.svg?raw";
import type { Step } from "../api/interpret";
import { stepText } from "./steps";

/**
 * RF-01: Claude reads the phrase; three pulsing dots. RF-74: `step`, the tool it calls now, names what it is doing;
 * else `slow` switches to the line saying it is taking longer (`useRequest`).
 */
export function Thinking({ slow, step }: { slow: boolean; step: Step | null }) {
  const { t } = useTranslation();
  const named = step && stepText(step);
  const line = named
    ? t(named[0], { ...named[1], module: named[1].module && t(`${named[1].module}.name`, { defaultValue: named[1].module }) })
    : t(slow ? "bar.slow" : "bar.thinking");
  return (
    <div className="bar-state" role="status">
      <Dots />
      <span className="bar-state-text bar-state-muted">{line}</span>
    </div>
  );
}

/** Three pulsing dots: something is under way. */
export function Dots() {
  return (
    <span className="bar-dots" aria-hidden>
      <span />
      <span />
      <span />
    </span>
  );
}

/** RF-03: the card went to its app; a check in the success tint. */
export function Saved({ module }: { module: string }) {
  const { t } = useTranslation();
  return (
    <div className="bar-state" role="status">
      <span className="bar-badge bar-badge-ok" aria-hidden dangerouslySetInnerHTML={{ __html: check }} />
      <span className="bar-state-text">
        {/* A module that saves nowhere (the PC, a recording) says it is done instead. */}
        {t([`${module}.saved`, "bar.saved"], { module: t(`${module}.name`, { defaultValue: module }) })}
      </span>
    </div>
  );
}

/** RF-38: no internet, or Claude itself isn't there: the phrase stays in the input and Retry sends it again. */
export function Unavailable({ code, onRetry }: { code: "offline" | "unavailable"; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="bar-state" role="alert">
      {/* Wifi off only for no internet; Claude not answering is a lost connection to it. */}
      <span
        className="bar-state-icon"
        aria-hidden
        dangerouslySetInnerHTML={{ __html: code === "offline" ? offline : noClaude }}
      />
      <span className="bar-state-text">
        {t(`bar.down.${code}`)}
        <span className="bar-state-hint">{t("bar.down.kept")}</span>
      </span>
      <button type="button" className="bar-button button-primary" onClick={onRetry}>
        {t("bar.send.retry")}
      </button>
    </div>
  );
}

/** RF-06: dictating, the mic takes the logo's place at the start of the input row. */
export function MicBadge() {
  return <span className="bar-badge bar-badge-mic" aria-hidden dangerouslySetInnerHTML={{ __html: mic }} />;
}
