import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadWhisperModel } from "../api/dictation";
import { onModulesChanged } from "../api/modules";
import { settings, setWhisperModel } from "../api/settings";
import { ActionButton } from "../common/Button";
import { WhisperModels, type WhisperModel } from "../settings/WhisperModels";
import "./consent.css";

/** The models to choose from, when Nexus needs one and has none (it is new here, or studyAid was just turned on); `null` when
 * there is nothing to ask, `undefined` while it is read. `ready`: the terms are accepted and there is an account. */
export function useModelChoice(ready: boolean) {
  const [models, setModels] = useState<WhisperModel[] | null>();
  useEffect(() => {
    if (!ready) return;
    const read = () =>
      settings()
        .then(({ whisperAsks, whisperModels }) => (whisperAsks ? whisperModels : null))
        .catch(() => null)
        .then(setModels);
    void read();
    const stop = onModulesChanged(read);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, [ready]);
  return { models, done: () => setModels(null) };
}

/** RF-06, RF-35: asked once, before the app: which model writes down what is said. Only the choice is waited for: its download
 * goes on behind the app, and one that is cut starts again with Nexus, since the person already said yes. */
export function VoiceModel({ models, onDone }: { models: WhisperModel[]; onDone: () => void }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState(models[0].name);
  const [failed, setFailed] = useState(false);
  const install = async () => {
    try {
      await setWhisperModel(chosen);
    } catch {
      return setFailed(true);
    }
    downloadWhisperModel(chosen).catch(() => {});
    onDone();
  };
  return (
    <main className="consent">
      <div className="consent-column">
        <h1 className="consent-title">{t("window.voiceModel.title")}</h1>
        <WhisperModels models={models} value={chosen} onChange={setChosen} />
        {failed && <p role="alert">{t("settings.errors.failed")}</p>}
        <div className="consent-actions">
          <ActionButton className="button button-primary" action={install}>
            {t("window.voiceModel.install")}
          </ActionButton>
        </div>
      </div>
    </main>
  );
}
