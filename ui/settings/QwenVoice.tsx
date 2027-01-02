import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cancelQwen, chooseQwen, downloadQwen, onQwen, qwen, removeQwen, setQwenFull, type Qwen } from "../api/studyaidVoice";
import { DownloadProgress } from "../common/DownloadProgress";
import { ModelChoice } from "./ModelChoice";

/** RF-35: which voice studyAid speaks with on this PC: Qwen, once downloaded, or Piper. Where Qwen would be
 * slow it says so, and the person decides. */
export default function QwenVoice() {
  const { t } = useTranslation();
  const [view, setView] = useState<Qwen | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<"downloadFailed" | "diskFull" | "chooseFailed" | "removeFailed" | null>(null);

  const reload = () => qwen().then(setView, () => setView(null));
  useEffect(() => {
    void reload();
    const stop = onQwen((update) => {
      if (update.state === "downloading") return setPercent(update.percent);
      setPercent(null);
      if (update.state === "failed") setError(update.diskFull ? "diskFull" : "downloadFailed");
      void reload();
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  if (!view) return null;
  const { gpu, slow, full, lacksGb, never, sizeMb, installed, chosen, failure } = view;
  const run = (action: Promise<void>, failed: NonNullable<typeof error>) => {
    setError(null);
    action.then(reload, () => {
      setPercent(null);
      setError(failed);
    });
  };
  const download = () => {
    setPercent(0);
    run(downloadQwen(), "downloadFailed");
  };
  const coming = percent ?? view.downloading;
  const speaks = installed && chosen && !failure;
  const now =
    failure && chosen
      ? t("settings.qwen.failed", { reason: failure })
      : speaks && !gpu
        ? t("settings.qwen.nowAhead")
        : t("settings.qwen.now", { voice: speaks ? "Qwen" : "Piper" });
  const warning = slow ? t("settings.qwen.slow", { seconds: slow }) : lacksGb ? t(never ? "settings.qwen.neverMemory" : "settings.qwen.noMemory", { gb: lacksGb }) : undefined;
  return (
    <fieldset className="settings-field">
      <legend>{t("settings.qwen.title")}</legend>
      <ModelChoice
        label={t("settings.qwen.title")}
        value={chosen ? "qwen" : "piper"}
        onChange={(id) => run(chooseQwen(id === "qwen"), "chooseFailed")}
        choices={[
          {
            id: "qwen",
            name: "Qwen",
            note: t(gpu ? "settings.qwen.note" : "settings.qwen.processorNote"),
            warning,
            standing: installed ? (
              // Inside its label, a click would choose it too.
              <button
                type="button"
                className="settings-button settings-danger"
                onClick={(event) => {
                  event.preventDefault();
                  run(removeQwen(), "removeFailed");
                }}
              >
                {t("settings.qwen.remove")}
              </button>
            ) : coming !== null ? (
              <span className="settings-hint mono">
                <DownloadProgress label={t("settings.whisperDownloading", { percent: coming })} onCancel={() => void cancelQwen()} />
              </span>
            ) : (
              <button type="button" className="button button-small" onClick={download}>
                {t("settings.qwen.download", { size: sizeMb })}
              </button>
            ),
          },
          { id: "piper", name: "Piper", note: t("settings.qwen.piperNote") },
        ]}
      />
      <p role="status" className={failure && chosen ? "settings-error" : "settings-hint"}>
        {now}
      </p>
      {!gpu && chosen && (
        <ModelChoice
          label={t("settings.qwen.speed")}
          value={full ? "full" : "quiet"}
          onChange={(id) => run(setQwenFull(id === "full"), "chooseFailed")}
          choices={(["quiet", "full"] as const).map((id) => ({ id, name: t(`settings.qwen.${id}`), note: t(`settings.qwen.${id}Note`) }))}
        />
      )}
      {error && (
        <p role="alert" className="settings-error">
          {t(`settings.qwen.${error}`, { size: sizeMb })}
        </p>
      )}
    </fieldset>
  );
}
