import { useEffect, useRef, useState } from "react";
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
import { onSessionChanged, sessionStatus } from "../api/session";
import { Button, Spinner } from "../common/Button";
import { Picker } from "../common/Picker";
import { RadioGroup } from "../common/RadioGroup";
import { ShortcutRecorder } from "../common/ShortcutRecorder";
import { Skeleton } from "../common/Skeleton";
import { Switch } from "../common/Switch";
import { useAction } from "../common/useAction";
import { openMeetingsSettings } from "../meetings/settingsLink";
import { logoFor } from "../window/icons";
import type { Save } from "./Settings";

const LANGUAGES: Language[] = ["system", "es", "en"];
const THEMES: Theme[] = ["system", "light", "dark"];
const ACCENT_DELAY_MS = 300;

interface Props {
  settings: Settings;
  save: Save;
}

/** RF-40: which modules are on; RNF-05: the websites the session signs in to show it. */
export function Modules({ save }: { save: Save }) {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const resetting = useAction(() => save({}, resetModuleOrder));
  // The module being turned on or off: its runtime may take a moment to start or stop.
  const [turning, setTurning] = useState<string | null>(null);
  const toggle = useAction(async (id: string, on: boolean) => {
    setTurning(id);
    await save({}, () => setModuleEnabled(id, on));
    setTurning(null);
  });

  useEffect(() => {
    listModules().then(setModules, () => setFailed(true));
    sessionStatus().then((status) => setSignedIn(status.signedIn), () => {});
    const unlisten = [onModulesChanged(setModules), onSessionChanged(setSignedIn)];
    return () => {
      unlisten.forEach((stop) => stop.then((stop) => stop()));
    };
  }, []);

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.modules")}</legend>
      {failed && (
        <p className="settings-error" role="alert">
          {t("window.loadFailed")}
        </p>
      )}
      {!modules && !failed && <Skeleton count={4} />}
      {modules?.map(({ id, enabled, view }) => (
        <Switch
          key={id}
          label={t(`${id}.name`, { defaultValue: id })}
          icon={<img className="logo settings-module-logo" src={logoFor(id)} alt="" />}
          checked={enabled}
          disabled={toggle.pending}
          busy={turning === id}
          // The list follows `modules-changed`; only an error needs showing.
          onChange={(on) => void toggle.run(id, on)}
        >
          {signedIn && enabled && view.kind === "web" && (
            <span className="settings-module-state">{t("settings.connected")}</span>
          )}
          {turning === id && <Spinner />}
        </Switch>
      ))}
      {/* It spends their Claude with nobody asking: said before it is turned on. */}
      {modules?.some(({ id }) => id === "studyaid") && <p className="settings-hint">{t("studyaid.settings.background")}</p>}
      <div className="settings-field">
        <Button className="settings-button" pending={resetting.pending} onClick={() => void resetting.run()}>
          {t("settings.resetOrder")}
        </Button>
      </div>
      {/* Meetings' own settings live in the Meetings view's gear, as Meeting Transcriber's. */}
      <p className="settings-hint">
        <button type="button" className="button" onClick={() => openMeetingsSettings()}>
          {t("settings.meetingsMoved")}
        </button>
      </p>
    </fieldset>
  );
}

/** RF-40: the shortcut that opens the bar. */
export function Shortcut({ settings, save }: Props) {
  const { t } = useTranslation();
  return (
    <fieldset className="settings-group">
      <legend>{t("settings.shortcuts")}</legend>
      <div className="settings-field">
        {t("settings.shortcut")}
        <ShortcutRecorder
          label={t("settings.shortcut")}
          value={settings.shortcut}
          onChange={(shortcut) => save({ shortcut }, () => setBarShortcut(shortcut))}
        />
      </div>
    </fieldset>
  );
}

/** RF-40: language, accent and start with Windows; RF-50: the theme. */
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
      <div className="settings-field">
        {t("settings.language")}
        <Picker
          label={t("settings.language")}
          value={settings.language}
          onChange={(value) => {
            const language = value as Language;
            save({ language }, () => setLanguage(language));
          }}
          choices={LANGUAGES.map((language) => ({ value: language, label: t(`settings.languages.${language}`) }))}
        />
      </div>

      <div className="settings-field">
        {t("settings.theme")}
        <Picker
          label={t("settings.theme")}
          value={settings.theme}
          onChange={(value) => {
            const theme = value as Theme;
            save({ theme }, () => setTheme(theme));
          }}
          choices={THEMES.map((theme) => ({ value: theme, label: t(`settings.themes.${theme}`) }))}
        />
      </div>

      <div className="settings-field">
        {t("settings.accent")}
        <RadioGroup
          label={t("settings.accent")}
          value={settings.accent === null ? "default" : "custom"}
          onChange={(value) => {
            // Custom starts from the accent showing now.
            const accent =
              value === "default"
                ? null
                : getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim();
            save({ accent }, () => setAccent(accent));
          }}
          choices={[
            { value: "default", label: t("settings.accentDefault") },
            { value: "custom", label: t("settings.accentCustom") },
          ]}
        />
        {settings.accent !== null && (
          <input
            type="color"
            aria-label={t("settings.accentCustom")}
            value={accentDraft ?? settings.accent}
            onChange={(e) => pickAccent(e.target.value)}
          />
        )}
      </div>

      <Switch
        label={t("settings.autostart")}
        checked={settings.autostart}
        onChange={(autostart) => save({ autostart }, () => setAutostart(autostart))}
      />
    </fieldset>
  );
}

/** RF-40: the Claude model. */
export function Models({ settings, save }: Props) {
  const { t } = useTranslation();
  return (
    <fieldset className="settings-group">
      <legend>{t("settings.sections.claude")}</legend>
      <div className="settings-field">
        {t("settings.claudeModel")}
        <Picker
          label={t("settings.claudeModel")}
          value={settings.claudeModel}
          onChange={(claudeModel) => save({ claudeModel }, () => setClaudeModel(claudeModel))}
          choices={settings.claudeModels.map((model) => ({
            value: model,
            label: t(`settings.models.${model}`, { defaultValue: model }),
          }))}
        />
      </div>
    </fieldset>
  );
}
