import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cancelWhisperModel, downloadWhisperModel, onDictation } from "../api/dictation";
import { setWhisperModel, type Settings } from "../api/settings";
import { DownloadProgress } from "../common/DownloadProgress";
import { GpuPack } from "./GpuPack";
import type { Save } from "./Settings";

interface Props {
  settings: Settings;
  save: Save;
  /** Reads the settings again: a download finished (the model is installed now) or was cancelled (the last installed
   * model is chosen again). */
  reload: () => void;
}

/** RF-06, RF-40, RF-58: the dictation model, each with its size and whether it is on this PC; the chosen one downloads here. */
export function Voice({ settings, save, reload }: Props) {
  const { t } = useTranslation();
  // The download's progress, while one runs.
  const [percent, setPercent] = useState<number | null>(null);
  // The failure's `dictation.errors` key: `download` (the network) or `download_failed` (anything else).
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const stop = onDictation((dictation) => {
      if (dictation.state === "downloading") setPercent(dictation.percent);
      else if (dictation.state === "ready" || dictation.state === "cancelled") {
        setPercent(null);
        reload();
      } else if (dictation.state === "failed" && dictation.error.code.startsWith("download")) {
        setPercent(null);
        setFailed(dictation.error.code);
      }
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const download = () => {
    setFailed(null);
    setPercent(0);
    downloadWhisperModel(settings.whisperModel).catch(() => {
      setPercent(null);
      setFailed("download_failed");
    });
  };

  const known = settings.whisperModels.some(({ name }) => name === settings.whisperModel);
  return (
    <fieldset className="settings-group">
      <legend>{t("settings.dictation")}</legend>
      <fieldset className="settings-field">
        <legend>{t("settings.whisperModel")}</legend>
        {/* A model saved by another version that this one doesn't offer: said so, so the person picks one. */}
        {!known && <p className="settings-hint">{t("settings.whisperUnknown", { model: settings.whisperModel })}</p>}
        <div className="voice-models">
          {settings.whisperModels.map(({ name, sizeMb, downloaded, slow }) => {
            const chosen = name === settings.whisperModel;
            return (
              <label key={name} className="voice-model" data-chosen={chosen || undefined}>
                <input
                  type="radio"
                  name="whisper"
                  className="check"
                  checked={chosen}
                  onChange={() => save({ whisperModel: name }, () => setWhisperModel(name))}
                />
                <span className="voice-model-text">
                  {t(`settings.models.${name}`, { defaultValue: name })}
                  <span className="settings-hint">
                    {t(slow ? "settings.whisperSizeSlow" : "settings.whisperSize", { model: name, size: sizeMb })}
                  </span>
                </span>
                {downloaded ? (
                  <span className="voice-installed">{t("settings.whisperInstalled")}</span>
                ) : chosen && percent !== null ? (
                  <span className="settings-hint mono">
                    <DownloadProgress
                      label={t("settings.whisperDownloading", { percent })}
                      onCancel={() => void cancelWhisperModel()}
                    />
                  </span>
                ) : (
                  chosen && (
                    // Pressed, it gives way to the progress at once: no second press.
                    <button type="button" className="button button-small" onClick={download}>
                      {t("settings.whisperDownload")}
                    </button>
                  )
                )}
              </label>
            );
          })}
        </div>
      </fieldset>
      <GpuPack onInstalled={reload} />
      {failed && (
        <p role="alert" className="settings-error">
          {t(`dictation.errors.${failed}`)}
        </p>
      )}
    </fieldset>
  );
}
