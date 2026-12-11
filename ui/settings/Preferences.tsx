import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { listModules, onModulesChanged, resetModuleOrder, type ModuleInfo } from "../api/modules";
import {
  setAccent,
  setAutostart,
  setBarShortcut,
  setClaudeModel,
  setLanguage,
  setModuleEnabled,
  setTheme,
  type Language,
  type Settings,
  type Theme,
} from "../api/settings";
import { Button, Spinner } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { useAction } from "../common/useAction";
import { logoFor } from "../window/icons";
import type { Save } from "./Settings";

const LANGUAGES: Language[] = ["system", "es", "en"];
const THEMES: Theme[] = ["system", "light", "dark"];
const MODIFIERS = ["Control", "Alt", "Shift", "Meta"];
const ACCENT_DELAY_MS = 300;

interface Props {
  settings: Settings;
  save: Save;
}

/** RF-40: which modules are on. */
export function Modules({ save }: { save: Save }) {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  // The module being turned on or off: its runtime may take a moment to start or stop.
  const [turning, setTurning] = useState<string | null>(null);
  const toggle = useAction(async (id: string, on: boolean) => {
    setTurning(id);
    await save({}, () => setModuleEnabled(id, on));
    setTurning(null);
  });

  useEffect(() => {
    listModules().then(setModules, () => setFailed(true));
    const unlisten = onModulesChanged(setModules);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.modules")}</legend>
      <p className="settings-hint">{t("settings.modulesHint")}</p>
      {failed && (
        <p className="settings-error" role="alert">
          {t("window.loadFailed")}
        </p>
      )}
      {!modules && !failed && <Skeleton count={4} />}
      {modules?.map(({ id, enabled }) => (
        <label key={id} className="settings-module">
          <img className="logo settings-module-logo" src={logoFor(id)} alt="" />
          <span className="settings-module-text">
            <span className="settings-module-name">{t(`${id}.name`, { defaultValue: id })}</span>
            <span className="settings-hint">{t(`settings.moduleHints.${id}`, { defaultValue: "" })}</span>
          </span>
          {turning === id && <Spinner />}
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={enabled}
            disabled={toggle.pending}
            aria-busy={turning === id || undefined}
            // The list follows `modules-changed`; only an error needs showing.
            onChange={(e) => void toggle.run(id, e.target.checked)}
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

/** RF-40: language, accent and start with Windows; RF-50: the theme. */
export function General({ settings, save }: Props) {
  const { t } = useTranslation();
  const resetting = useAction(() => save({}, resetModuleOrder));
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

      <label className="settings-field">
        {t("settings.theme")}
        <select
          className="settings-input"
          value={settings.theme}
          onChange={(e) => {
            const theme = e.target.value as Theme;
            save({ theme }, () => setTheme(theme));
          }}
        >
          {THEMES.map((theme) => (
            <option key={theme} value={theme}>
              {t(`settings.themes.${theme}`)}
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

      <div className="settings-field">
        <Button className="settings-button" pending={resetting.pending} onClick={() => void resetting.run()}>
          {t("settings.resetOrder")}
        </Button>

        <p className="settings-hint">{t("settings.resetOrderHint")}</p>
      </div>
    </fieldset>
  );
}

/** RF-40: the Claude model. */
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
    </fieldset>
  );
}
