import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { cancelDictation, cancelWhisperModel, downloadWhisperModel, type Dictation } from "../api/dictation";
import { ActionButton, Button } from "../common/Button";
import { DownloadProgress } from "../common/DownloadProgress";
import { Icon } from "../common/Icon";
import { Dots } from "./BarStates";

/**
 * RF-06: what dictation is doing, under the input. With no voice model on this PC it asks before downloading it
 * (RNF-02: hundreds of MB), then shows the download's progress, which × cancels. While it listens or transcribes,
 * × (or Esc) ends the session: nothing else does.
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
        <ActionButton className="bar-button button-primary" action={() => downloadWhisperModel(dictation.model).catch(onDismiss)}>
          {t("dictation.download")}
        </ActionButton>
        <button type="button" className="bar-button" onClick={onDismiss}>
          {t("dictation.notNow")}
        </button>
      </div>
    );
  if (dictation.state === "idle" || dictation.state === "text" || dictation.state === "cancelled" || dictation.state === "partial")
    return null;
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
  const running = dictation.state === "recording" || dictation.state === "transcribing";
  return (
    <p className={`bar-line bar-${dictation.state}`} role="status">
      <span className="download-progress">
        {/* RF-74: the microphone closed; the words are on their way, so the line never looks stuck. */}
        {dictation.state === "transcribing" && <Dots />}
        {t(`dictation.${key}`)}
        {running && (
          <Button
            className="download-cancel"
            aria-label={t("dictation.cancel")}
            title={t("dictation.cancel")}
            onClick={() => void cancelDictation().catch(() => {})}
          >
            <Icon svg={dismissIcon} small />
          </Button>
        )}
      </span>
    </p>
  );
}
