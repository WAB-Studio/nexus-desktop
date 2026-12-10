import { useEffect, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { listModules, onModulesChanged, type ModuleInfo } from "../api/modules";
import {
  setAccent,
  setAutostart,
  setBarShortcut,
  setClaudeModel,
  setWhisperModel,
  setLanguage,
  setModuleEnabled,
  type Language,
  type Settings,
} from "../api/settings";
import type { Save } from "./Settings";

const LANGUAGES: Language[] = ["system", "es", "en"];
const MODIFIERS = ["Control", "Alt", "Shift", "Meta"];

/** RF-40: modules, shortcut, language, accent, Claude model and start with Windows. */
export function Preferences({ settings, save }: { settings: Settings; save: Save }) {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[]>([]);

  useEffect(() => {
    listModules().then(setModules);
    const unlisten = onModulesChanged(setModules);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  // The person presses the new combination; Tab and keys without a modifier keep working as usual.
  const recordShortcut = (event: KeyboardEvent<HTMLInputElement>) => {
    const modifiers = [
      event.ctrlKey && "Ctrl",
      event.altKey && "Alt",
      event.shiftKey && "Shift",
      event.metaKey && "Super",
    ].filter(Boolean);
    // Shift+Tab too must still leave the box.
    if (modifiers.length === 0 || MODIFIERS.includes(event.key) || event.key === "Tab") return;
    event.preventDefault();
    const shortcut = [...modifiers, event.code.replace(/^(Key|Digit)/, "")].join("+");
    save({ shortcut }, () => setBarShortcut(shortcut));
  };

  return (
    <>
      <fieldset className="settings-group">
        <legend>{t("settings.modules")}</legend>
        {modules.map(({ id, enabled }) => (
          <label key={id} className="settings-check">
            <input
              type="checkbox"
              checked={enabled}
              // The list follows `modules-changed`; only an error needs showing.
              onChange={(e) => save({}, () => setModuleEnabled(id, e.target.checked))}
            />
            {t(`${id}.name`, { defaultValue: id })}
          </label>
        ))}
      </fieldset>

      <fieldset className="settings-group">
        <legend>{t("settings.general")}</legend>
        <label className="settings-field">
          {t("settings.shortcut")}
          <input
            className="settings-input"
            value={settings.shortcut}
            readOnly
            aria-describedby="shortcut-hint"
            onKeyDown={recordShortcut}
          />
        </label>
        <p id="shortcut-hint" className="settings-hint">
          {t("settings.shortcutHint")}
        </p>

        <label className="settings-field">
          {t("settings.language")}
          <select
            className="settings-input"
            value={settings.language}
            onChange={(e) => {
              const language = e.target.value as Language;
              save({ language }, () => setLanguage(language));
            }}
          >
            {LANGUAGES.map((language) => (
              <option key={language} value={language}>
                {t(`settings.languages.${language}`)}
              </option>
            ))}
          </select>
        </label>

        <div className="settings-field" role="group" aria-label={t("settings.accent")}>
          {t("settings.accent")}
          <label className="settings-check">
            <input
              type="radio"
              name="accent"
              checked={settings.accent === null}
              onChange={() => save({ accent: null }, () => setAccent(null))}
            />
            {t("settings.accentWindows")}
          </label>
          <label className="settings-check">
            <input
              type="radio"
              name="accent"
              checked={settings.accent !== null}
              onChange={() => {
                const accent = getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim();
                save({ accent }, () => setAccent(accent));
              }}
            />
            {t("settings.accentCustom")}
          </label>
          {settings.accent !== null && (
            <input
              type="color"
              aria-label={t("settings.accentCustom")}
              value={settings.accent}
              onChange={(e) => {
                const accent = e.target.value;
                save({ accent }, () => setAccent(accent));
              }}
            />
          )}
        </div>

        <label className="settings-field">
          {t("settings.claudeModel")}
          <select
            className="settings-input"
            value={settings.claudeModel}
            onChange={(e) => {
              const claudeModel = e.target.value;
              save({ claudeModel }, () => setClaudeModel(claudeModel));
            }}
          >
            {settings.claudeModels.map((model) => (
              <option key={model} value={model}>
                {t(`settings.models.${model}`, { defaultValue: model })}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-field">
          {t("settings.whisperModel")}
          <select
            className="settings-input"
            value={settings.whisperModel}
            onChange={(e) => {
              const whisperModel = e.target.value;
              save({ whisperModel }, () => setWhisperModel(whisperModel));
            }}
          >
            {settings.whisperModels.map((model) => (
              <option key={model} value={model}>
                {t(`settings.models.${model}`, { defaultValue: model })}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-check">
          <input
            type="checkbox"
            checked={settings.autostart}
            onChange={(e) => {
              const autostart = e.target.checked;
              save({ autostart }, () => setAutostart(autostart));
            }}
          />
          {t("settings.autostart")}
        </label>
      </fieldset>
    </>
  );
}
