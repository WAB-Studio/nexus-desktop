import { useTranslation } from "react-i18next";
import { DeepgramKey } from "../../settings/DeepgramKey";
import { useTestMcp } from "../../testing/useTestMcp";

/** Meetings ⚙ › Transcription: the Deepgram key (credential store only); the Corrections follow it. */
export function Transcription() {
  const { t } = useTranslation();
  // A test run's meetings go to the fake Deepgram, key or not (R3-11).
  const testing = useTestMcp()?.on ?? false;
  return <DeepgramKey>{testing && <p className="settings-hint">{t("meetingsSettings.deepgram.testing")}</p>}</DeepgramKey>;
}
