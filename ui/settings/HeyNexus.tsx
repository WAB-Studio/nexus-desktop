import { useState } from "react";
import { useTranslation } from "react-i18next";
import { setWakeLearn, setWakeScreenshot, setWakeWord, type Settings } from "../api/settings";
import { forgetWakeVoice, importWakeRecordings } from "../api/wake";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import type { Save } from "./Settings";
import { TrainVoice } from "./TrainVoice";

type Notice = { kind: "imported"; pos: number; neg: number; room: number } | { kind: "forgotten" } | { kind: "error" };

/** RF-56, RF-55: the wake word, learning from the person's voice, training it, importing takes and forgetting them. */
export function HeyNexus({ settings, save }: { settings: Settings; save: Save }) {
  const { t } = useTranslation();
  const [training, setTraining] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const importing = useAction(() => {
    setNotice(null);
    return importWakeRecordings().then(
      (counts) => counts && setNotice({ kind: "imported", ...counts }),
      () => setNotice({ kind: "error" }),
    );
  });

  const forgetting = useAction(() =>
    forgetWakeVoice()
      .then(
        () => setNotice({ kind: "forgotten" }),
        () => setNotice({ kind: "error" }),
      )
      .finally(() => setConfirming(false)),
  );

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.heyNexus.title")}</legend>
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
      <label className="settings-module">
        <span className="settings-module-text">
          <span className="settings-module-name">{t("settings.heyNexus.learn")}</span>
          <span className="settings-hint">{t("settings.heyNexus.learnHint")}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={settings.wakeWord && settings.wakeLearn}
          disabled={!settings.wakeWord}
          onChange={(e) => save({ wakeLearn: e.target.checked }, () => setWakeLearn(e.target.checked))}
        />
      </label>
      <label className="settings-module">
        <span className="settings-module-text">
          <span className="settings-module-name">{t("settings.heyNexus.screenshot")}</span>
          <span className="settings-hint">{t("settings.heyNexus.screenshotHint")}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={settings.wakeWord && settings.wakeScreenshot}
          disabled={!settings.wakeWord}
          onChange={(e) => save({ wakeScreenshot: e.target.checked }, () => setWakeScreenshot(e.target.checked))}
        />
      </label>
      {training ? (
        <TrainVoice onClose={() => setTraining(false)} />
      ) : (
        <div className="train-voice-actions">
          <button type="button" className="button button-primary" onClick={() => setTraining(true)}>
            {t("settings.heyNexus.train")}
          </button>
          <Button className="button" pending={importing.pending} onClick={() => void importing.run()}>
            {t("settings.heyNexus.import")}
          </Button>
          {confirming ? (
            <>
              <Button className="button" pending={forgetting.pending} onClick={() => void forgetting.run()}>
                {t("settings.heyNexus.forgetConfirm")}
              </Button>

              <button type="button" className="button" onClick={() => setConfirming(false)}>
                {t("settings.heyNexus.forgetCancel")}
              </button>
            </>
          ) : (
            <button type="button" className="button" onClick={() => setConfirming(true)}>
              {t("settings.heyNexus.forget")}
            </button>
          )}
        </div>
      )}
      {notice?.kind === "imported" && (
        <p role="status">{t("settings.heyNexus.imported", { pos: notice.pos, neg: notice.neg, room: notice.room })}</p>
      )}
      {notice?.kind === "forgotten" && <p role="status">{t("settings.heyNexus.forgotten")}</p>}
      {notice?.kind === "error" && (
        <p role="alert" className="settings-error">
          {t("settings.heyNexus.failed")}
        </p>
      )}
    </fieldset>
  );
}
