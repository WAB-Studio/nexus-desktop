import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { defaultRulesFile, readRulesFile, rulesFiles, writeRulesFile, type RulesFile } from "../api/settings";
import { Markdown } from "../markdown/Markdown";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

const key = (file: RulesFile) => `${file.module}/${file.file}`;

/** RF-41: each module's rules file, edited here. */
export function Rules({ onError }: { onError: (code: string) => void }) {
  const { t } = useTranslation();
  const [files, setFiles] = useState<RulesFile[]>([]);
  const [chosen, setChosen] = useState<RulesFile | null>(null);
  // What the file holds now, and what the box holds.
  const [loaded, setLoaded] = useState("");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState(false);
  const unsaved = text !== loaded;
  const fail = (e: unknown) => onError(errorCode(e));

  useEffect(() => {
    rulesFiles().then((all) => {
      setFiles(all);
      setChosen(all[0] ?? null);
    }, fail);
  }, []); // Once per opening; `onError` never changes.

  useEffect(() => {
    if (!chosen) return;
    setSaved(false);
    readRulesFile(chosen).then((read) => {
      setLoaded(read);
      setText(read);
    }, fail);
  }, [chosen]);

  const label = (file: RulesFile) =>
    t(file.file === "exclude.txt" ? "settings.rulesExclude" : "settings.rulesFile", {
      module: t(`${file.module}.name`, { defaultValue: file.module }),
    });

  const writing = useAction(async () => {
    if (!chosen) return;
    await writeRulesFile(chosen, text).then(() => {
      setLoaded(text);
      setSaved(true);
    }, fail);
  });

  const restore = () => {
    if (!chosen) return;
    setSaved(false);
    defaultRulesFile(chosen).then(setText, fail);
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.rules")}</legend>
      <p className="settings-hint">{t("settings.rulesHint")}</p>
      {files.length === 0 && <p className="settings-hint">{t("settings.rulesEmpty")}</p>}
      {chosen && (
        <>
          <label className="settings-field">
            {t("settings.rulesChoose")}
            <select
              className="settings-input"
              value={key(chosen)}
              // Switching would drop the edit: save or cancel first.
              disabled={unsaved}
              onChange={(e) => setChosen(files.find((file) => key(file) === e.target.value) ?? null)}
            >
              {files.map((file) => (
                <option key={key(file)} value={key(file)}>
                  {label(file)}
                </option>
              ))}
            </select>
          </label>
          {preview ? (
            <Markdown text={text} className="settings-input settings-editor" />
          ) : (
            <textarea
              className="settings-input settings-editor"
              aria-label={label(chosen)}
              spellCheck={false}
              value={text}
              onChange={(e) => {
                setSaved(false);
                setText(e.target.value);
              }}
            />
          )}
          <div className="settings-row">
            <button type="button" className="settings-button" aria-pressed={preview} onClick={() => setPreview(!preview)}>
              {t("settings.rulesPreview")}
            </button>
            <button type="button" className="settings-button" onClick={restore}>
              {t("settings.rulesRestore")}
            </button>
            <button type="button" className="settings-button" disabled={!unsaved} onClick={() => setText(loaded)}>
              {t("settings.cancel")}
            </button>
            <Button
              className="settings-button button-primary"
              disabled={!unsaved}
              pending={writing.pending}
              onClick={() => void writing.run()}
            >
              {t("settings.save")}
            </Button>
            {/* Last, so the buttons don't move when it appears. */}
            <span role="status" className="settings-hint">
              {unsaved ? t("settings.rulesUnsaved") : saved ? t("settings.rulesSaved") : ""}
            </span>
          </div>
        </>
      )}
    </fieldset>
  );
}
