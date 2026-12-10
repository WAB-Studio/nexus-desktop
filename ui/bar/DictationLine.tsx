import { useTranslation } from "react-i18next";
import { downloadWhisperModel, type Dictation } from "../api/dictation";

/**
 * RF-06: what dictation is doing, under the input. With no voice model on this PC it asks before downloading it
 * (RNF-02: hundreds of MB), then shows the download's progress.
 */
export function DictationLine({ dictation, onDismiss }: { dictation: Dictation; onDismiss: () => void }) {
  const { t } = useTranslation();
  if (dictation.state === "failed")
    return (
      <p className="bar-line bar-notice" role="alert">
        {t(`dictation.errors.${dictation.error.code}`, { defaultValue: t("bar.errors.failed") })}
      </p>
    );
  if (dictation.state === "missing")
    return (
      <div className="bar-line bar-send" role="alert">
        <span>{t("dictation.missing", { size: dictation.size_mb })}</span>
        <button type="button" className="bar-button button-primary" onClick={() => downloadWhisperModel().catch(onDismiss)}>
          {t("dictation.download")}
        </button>
        <button type="button" className="bar-button" onClick={onDismiss}>
          {t("dictation.notNow")}
        </button>
      </div>
    );
  if (dictation.state === "idle" || dictation.state === "text") return null;
  return (
    <p className={`bar-line bar-${dictation.state}`} role="status">
      {t(`dictation.${dictation.state}`, { percent: dictation.state === "downloading" ? dictation.percent : 0 })}
    </p>
  );
}
