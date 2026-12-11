import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  cancelWhisperGpu,
  downloadWhisperGpu,
  onWhisperGpu,
  removeWhisperGpu,
  whisperGpu,
  type WhisperGpu,
} from "../api/dictation";

/**
 * RF-58: the NVIDIA GPU pack, offered only on a PC with an NVIDIA GPU (or with the pack already here).
 * `onInstalled` reloads Settings: the pack's model now shows as installed.
 */
export function GpuPack({ onInstalled }: { onInstalled: () => void }) {
  const { t } = useTranslation();
  const [view, setView] = useState<WhisperGpu | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<"downloadFailed" | "removeFailed" | null>(null);

  const reload = () => whisperGpu().then(setView, () => setView(null));
  useEffect(() => {
    reload();
    const stop = onWhisperGpu((update) => {
      if (update.state === "downloading") return setPercent(update.percent);
      setPercent(null);
      if (update.state === "failed") setError("downloadFailed");
      if (update.state === "ready") onInstalled();
      reload();
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  if (!view || (!view.gpu && !view.installed)) return null;

  const download = () => {
    setError(null);
    setPercent(0);
    downloadWhisperGpu().catch(() => {
      setPercent(null);
      setError("downloadFailed");
    });
  };
  const remove = () => {
    setError(null);
    removeWhisperGpu().then(reload, () => setError("removeFailed"));
  };
  const busy = percent !== null || view.downloading;
  const model = t(`settings.models.${view.model}`, { defaultValue: view.model });

  return (
    <fieldset className="settings-field">
      <legend>{t("settings.gpu.title")}</legend>
      {view.enabled && view.installed ? (
        <>
          <div className="settings-row">
            <span role="status" className={view.failure ? "settings-error" : "voice-installed"}>
              {view.failure
                ? t("settings.gpu.failed", { reason: view.failure })
                : view.gpu
                  ? t("settings.gpu.active", { gpu: view.gpu })
                  : t("settings.gpu.activeNoName")}
            </span>
            <button type="button" className="settings-button settings-danger" onClick={remove}>
              {t("settings.gpu.remove")}
            </button>
          </div>
          <p className="settings-hint">{t("settings.gpu.model", { model })}</p>
        </>
      ) : busy ? (
        <div className="settings-row">
          <span className="settings-hint mono">{t("settings.gpu.downloading", { percent: percent ?? 0 })}</span>
          <button type="button" className="settings-button" onClick={() => void cancelWhisperGpu()}>
            {t("settings.gpu.cancel")}
          </button>
        </div>
      ) : (
        <>
          <div className="settings-row">
            <button type="button" className="settings-button" onClick={download}>
              {t("settings.gpu.use", { size: view.sizeMb })}
            </button>
          </div>
          {view.gpu && <p className="settings-hint">{t("settings.gpu.useHint", { gpu: view.gpu })}</p>}
        </>
      )}
      {error && (
        <p role="alert" className="settings-error">
          {t(`settings.gpu.${error}`)}
        </p>
      )}
    </fieldset>
  );
}
