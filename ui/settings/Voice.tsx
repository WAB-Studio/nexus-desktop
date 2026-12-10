import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadWhisperModel, onDictation } from "../api/dictation";
import { setWakeWord, setWhisperModel, type Settings } from "../api/settings";
import type { Save } from "./Settings";

interface Props {
  settings: Settings;
  save: Save;
  /** Reads the settings again: a download finished, so the model is installed now. */
  reload: () => void;
}

/** RF-06, RF-40, RF-44: "Hey Nexus", then the dictation model, each with its size and whether it is on this PC; the chosen one downloads here. */
export function Voice({ settings, save, reload }: Props) {
  const { t } = useTranslation();
  // The download's progress, while one runs.
  const [percent, setPercent] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const stop = onDictation((dictation) => {
      if (dictation.state === "downloading") setPercent(dictation.percent);
      else if (dictation.state === "ready") {
        setPercent(null);
        reload();
      } else if (dictation.state === "failed" && dictation.error.code === "download") {
        setPercent(null);
        setFailed(true);
      }
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const download = () => {
    setFailed(false);
    setPercent(0);
    downloadWhisperModel().catch(() => {
      setPercent(null);
      setFailed(true);
    });
  };

  const known = settings.whisperModels.some(({ name }) => name === settings.whisperModel);
  return (
    <fieldset className="settings-group">
      <legend>{t("settings.sections.voice")}</legend>
      <label className="settings-module">
        <span className="settings-module-text">
          <span className="settings-module-name">{t("settings.wakeWord")}</span>
          <span className="settings-hint">{t("settings.wakeWordHint")}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={settings.wakeWord}
          onChange={(e) => save({ wakeWord: e.target.checked }, () => setWakeWord(e.target.checked))}
        />
      </label>
      <fieldset className="settings-field">
        <legend>{t("settings.whisperModel")}</legend>
        {/* A model saved by another version that this one doesn't offer: said so, so the person picks one. */}
        {!known && <p className="settings-hint">{t("settings.whisperUnknown", { model: settings.whisperModel })}</p>}
        <div className="voice-models">
          {settings.whisperModels.map(({ name, sizeMb, downloaded }) => {
            const chosen = name === settings.whisperModel;
            return (
              <label key={name} className="voice-model" data-chosen={chosen || undefined}>
                <input
                  type="radio"
                  name="whisper"
                  checked={chosen}
                  onChange={() => save({ whisperModel: name }, () => setWhisperModel(name))}
                />
                <span className="voice-model-text">
                  {t(`settings.models.${name}`, { defaultValue: name })}
                  <span className="settings-hint">{t("settings.whisperSize", { model: name, size: sizeMb })}</span>
                </span>
                {downloaded ? (
                  <span className="voice-installed">{t("settings.whisperInstalled")}</span>
                ) : chosen && percent !== null ? (
                  <span className="settings-hint mono">{t("settings.whisperDownloading", { percent })}</span>
                ) : (
                  chosen && (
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
      {failed && (
        <p role="alert" className="settings-error">
          {t("dictation.errors.download")}
        </p>
      )}
    </fieldset>
  );
}
