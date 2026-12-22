import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadWhisperModel } from "../api/dictation";
import { settings, setWhisperModel } from "../api/settings";
import { ActionButton } from "../common/Button";
import { WhisperModels, type WhisperModel } from "../settings/WhisperModels";
import "./consent.css";

/** The models to choose from on a PC that has none and nobody chose; `null` when there is nothing to ask, `undefined`
 * while it is read. `ready`: the terms are accepted and there is an account. */
export function useModelChoice(ready: boolean) {
  const [models, setModels] = useState<WhisperModel[] | null>();
  useEffect(() => {
    if (!ready) return;
    settings()
      .then(({ whisperChosen, whisperModels }) => (whisperChosen || whisperModels.some(({ downloaded }) => downloaded) ? null : whisperModels))
      .catch(() => null)
      .then(setModels);
  }, [ready]);
  return { models, done: () => setModels(null) };
}

/** RF-06, RF-35: asked once, before the app: which model writes down what is said. Its download goes on behind the app; one
 * that is cut starts again with Nexus, since the person already said yes. */
export function VoiceModel({ models, onDone }: { models: WhisperModel[]; onDone: () => void }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState(models[0].name);
  const [failed, setFailed] = useState(false);
  const install = async () => {
    try {
      await setWhisperModel(chosen);
      await downloadWhisperModel(chosen);
      onDone();
    } catch {
      setFailed(true);
    }
  };
  return (
    <main className="consent">
      <div className="consent-column">
        <h1 className="consent-title">{t("window.voiceModel.title")}</h1>
        <WhisperModels models={models} value={chosen} onChange={setChosen} />
        {failed && <p role="alert">{t("dictation.errors.download_failed")}</p>}
        <div className="consent-actions">
          <ActionButton className="button button-primary" action={install}>
            {t("window.voiceModel.install")}
          </ActionButton>
        </div>
      </div>
    </main>
  );
}
