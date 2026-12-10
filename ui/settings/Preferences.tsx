import { useEffect, useRef, useState, type KeyboardEvent } from "react";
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
import { logoFor } from "../window/icons";
import type { Save } from "./Settings";

const LANGUAGES: Language[] = ["system", "es", "en"];
const MODIFIERS = ["Control", "Alt", "Shift", "Meta"];
const ACCENT_DELAY_MS = 300;

interface Props {
  settings: Settings;
  save: Save;
}

/** RF-40: which modules are on. */
export function Modules({ save }: { save: Save }) {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[]>([]);

  useEffect(() => {
    listModules().then(setModules);
    const unlisten = onModulesChanged(setModules);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.modules")}</legend>
      <p className="settings-hint">{t("settings.modulesHint")}</p>
      {modules.map(({ id, enabled }) => (
        <label key={id} className="settings-module">
          <img className="logo settings-module-logo" src={logoFor(id)} alt="" />
          <span className="settings-module-text">
            <span className="settings-module-name">{t(`${id}.name`, { defaultValue: id })}</span>
            <span className="settings-hint">{t(`settings.moduleHints.${id}`, { defaultValue: "" })}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={enabled}
            // The list follows `modules-changed`; only an error needs showing.
            onChange={(e) => save({}, () => setModuleEnabled(id, e.target.checked))}
          />
        </label>
      ))}
    </fieldset>
  );
}

/** RF-40: the shortcut that opens the bar. */
export function Shortcut({ settings, save }: Props) {
  const { t } = useTranslation();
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
    <fieldset className="settings-group">
      <legend>{t("settings.shortcuts")}</legend>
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
    </fieldset>
  );
}

/** RF-40: language, accent and start with Windows. */
export function General({ settings, save }: Props) {
  const { t } = useTranslation();
  // While the picker is dragged the color only previews here; it is saved (and sent to every window) once it rests.
  const [accentDraft, setAccentDraft] = useState<string | null>(null);
  const accentTimer = useRef<number | undefined>(undefined);
  const commitAccent = useRef(() => {});

  // Leaving the section mid-drag still saves the color.
  useEffect(() => () => {
    window.clearTimeout(accentTimer.current);
    commitAccent.current();
  }, []);

  const pickAccent = (accent: string) => {
    setAccentDraft(accent);
    document.documentElement.style.setProperty("--color-accent", accent);
    window.clearTimeout(accentTimer.current);
    commitAccent.current = () => {
      commitAccent.current = () => {};
      setAccentDraft(null);
      save({ accent }, () => setAccent(accent));
    };
    accentTimer.current = window.setTimeout(() => commitAccent.current(), ACCENT_DELAY_MS);
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.general")}</legend>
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
          {t("settings.accentDefault")}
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
            value={accentDraft ?? settings.accent}
            onChange={(e) => pickAccent(e.target.value)}
          />
        )}
      </div>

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
  );
}

/** RF-40: the Claude model and the dictation model. */
export function Models({ settings, save }: Props) {
  const { t } = useTranslation();
  return (
    <fieldset className="settings-group">
      <legend>{t("settings.sections.claude")}</legend>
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
          {/* A model saved by another version that this one doesn't offer: said so, so the person picks one. */}
          {!settings.whisperModels.some(({ name }) => name === settings.whisperModel) && (
            <option value={settings.whisperModel} disabled>
              {t("settings.whisperUnknown", { model: settings.whisperModel })}
            </option>
          )}
          {settings.whisperModels.map(({ name, sizeMb, downloaded }) => (
            <option key={name} value={name}>
              {t(downloaded ? "settings.whisperDownloaded" : "settings.whisperToDownload", {
                model: t(`settings.models.${name}`, { defaultValue: name }),
                size: sizeMb,
              })}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}
