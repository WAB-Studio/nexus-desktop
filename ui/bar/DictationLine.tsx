import { useTranslation } from "react-i18next";
import { cancelWhisperModel, downloadWhisperModel, type Dictation } from "../api/dictation";
import { ActionButton } from "../common/Button";
import { DownloadProgress } from "../common/DownloadProgress";

/**
 * RF-06: what dictation is doing, under the input. With no voice model on this PC it asks before downloading it
 * (RNF-02: hundreds of MB), then shows the download's progress, which × cancels.
 */
export function DictationLine({
  dictation,
  handsFree,
  onDismiss,
}: {
  dictation: Dictation;
  /** Started by "Hey Nexus" (RF-56): it ends by itself, so there is no key to release. */
  handsFree: boolean;
  onDismiss: () => void;
}) {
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
        <ActionButton className="bar-button button-primary" action={() => downloadWhisperModel().catch(onDismiss)}>
          {t("dictation.download")}
        </ActionButton>
        <button type="button" className="bar-button" onClick={onDismiss}>
          {t("dictation.notNow")}
        </button>
      </div>
    );
  if (dictation.state === "idle" || dictation.state === "text" || dictation.state === "cancelled") return null;
  if (dictation.state === "downloading")
    return (
      <p className="bar-line bar-downloading">
        <DownloadProgress
          label={t("dictation.downloading", { percent: dictation.percent })}
          onCancel={() => void cancelWhisperModel()}
        />
      </p>
    );
  const key = handsFree && dictation.state === "recording" ? "recordingHandsFree" : dictation.state;
  return (
    <p className={`bar-line bar-${dictation.state}`} role="status">
      {t(`dictation.${key}`)}
    </p>
  );
}
