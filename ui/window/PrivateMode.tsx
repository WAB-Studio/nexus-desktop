import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  endPrivateMode,
  onPrivateModeAsk,
  onPrivateModeChanged,
  privateModeStatus,
  setPrivateMode,
  type PrivateLength,
  type PrivateStatus,
} from "../api/privateMode";
import { privateIcon } from "./icons";
import "./privateMode.css";

const lengths: PrivateLength[] = ["half_hour", "hour", "until_off"];

/** RF-44: the sidebar's switch and indicator. A recording in progress is never stopped without asking. */
export function PrivateMode() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<PrivateStatus | null>(null);
  const [choosing, setChoosing] = useState(false);
  // The length waiting for the answer about a meeting being recorded.
  const [asking, setAsking] = useState<PrivateLength | null>(null);

  useEffect(() => {
    privateModeStatus().then(setStatus, () => {});
    const stops = [onPrivateModeChanged(setStatus), onPrivateModeAsk(setAsking)];
    return () => stops.forEach((stop) => stop.then((unlisten) => unlisten()));
  }, []);

  const turnOn = (length: PrivateLength, stopRecording?: boolean) => {
    setChoosing(false);
    setAsking(null);
    setPrivateMode(length, stopRecording).then(setStatus, (error) => {
      if (error?.code === "recording") setAsking(length);
    });
  };

  if (!status) return null;
  if (asking)
    return (
      <div
        className="private-ask"
        role="alertdialog"
        aria-label={t("privateMode.ask.question")}
        onKeyDown={(event) => {
          if (event.key === "Escape") setAsking(null);
        }}
      >
        <p>{t("privateMode.ask.question")}</p>
        <button type="button" className="row-button row-danger" autoFocus onClick={() => turnOn(asking, true)}>
          {t("privateMode.ask.stop")}
        </button>
        <button type="button" className="row-button" onClick={() => turnOn(asking, false)}>
          {t("privateMode.ask.keep")}
        </button>
        <button type="button" className="row-button" onClick={() => setAsking(null)}>
          {t("privateMode.ask.cancel")}
        </button>
      </div>
    );

  const label = !status.on
    ? t("privateMode.name")
    : status.untilMs === null
      ? t("privateMode.untilOff")
      : t("privateMode.until", {
          time: new Intl.DateTimeFormat(i18n.language, { timeStyle: "short" }).format(status.untilMs),
        });
  return (
    <div className="private-mode" data-on={status.on || undefined}>
      <button
        type="button"
        className="sidebar-item private-toggle"
        aria-pressed={status.on}
        aria-expanded={status.on ? undefined : choosing}
        aria-keyshortcuts="Control+Alt+P"
        title={status.on ? `${label} · ${t("privateMode.end")}` : label}
        onClick={() => (status.on ? endPrivateMode().catch(() => {}) : setChoosing(!choosing))}
      >
        <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: privateIcon }} />
        <span className="sidebar-label">{label}</span>
      </button>
      {choosing && !status.on && (
        <div className="private-lengths" role="group" aria-label={t("privateMode.choose")}>
          {lengths.map((length) => (
            <button key={length} type="button" className="row-button" onClick={() => turnOn(length)}>
              {t(`privateMode.length.${length}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
