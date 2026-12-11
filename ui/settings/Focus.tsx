import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { focusState, onFocusChanged, setFocus, setFocusLists, type FocusView } from "../api/focus";
import { FocusSuggestions } from "./FocusSuggestions";
import "./focus.css";

/** RF-59: Focus mode's switch, its games and sites, and suggestions from TimeLog. */
export function Focus({ onError }: { onError: (code: string) => void }) {
  const { t } = useTranslation();
  const [view, setView] = useState<FocusView | null>(null);

  useEffect(() => {
    focusState().then(setView, (e) => onError(errorCode(e)));
    // The tray and the bar switch it too.
    const unlisten = onFocusChanged(setView);
    return () => void unlisten.then((stop) => stop());
  }, []);

  if (!view) return null;
  const fail = (e: unknown) => onError(errorCode(e));
  const saveLists = (games: string[], sites: string[]) => setFocusLists(games, sites).catch(fail);

  return (
    <>
      <fieldset className="settings-group">
        <legend>{t("focus.settings.switch")}</legend>
        <label className="settings-module">
          <span className="settings-module-text">
            <span className="settings-module-name">{t("focus.settings.switch")}</span>
            <span className="settings-hint">{t("focus.settings.switchHint")}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={view.on}
            onChange={(e) => setFocus(e.target.checked).catch(fail)}
          />
        </label>
        {view.on && !view.sitesBlocked && (
          <p role="status" className="settings-hint">
            {t("focus.settings.proxyInUse")}
          </p>
        )}
        <p className="settings-hint">{t("focus.settings.managedHint")}</p>
      </fieldset>
      <FocusList
        title={t("focus.settings.sites")}
        hint={t("focus.settings.sitesHint")}
        placeholder={t("focus.settings.newSite")}
        items={view.sites}
        onChange={(sites) => saveLists(view.games, sites)}
      />
      <FocusSuggestions blocked={view.sites} onBlock={(sites) => saveLists(view.games, [...view.sites, ...sites])} />
      <FocusList
        title={t("focus.settings.games")}
        hint={t("focus.settings.gamesHint")}
        placeholder={t("focus.settings.newGame")}
        items={view.games}
        onChange={(games) => saveLists(games, view.sites)}
      />
    </>
  );
}

interface ListProps {
  title: string;
  hint: string;
  placeholder: string;
  items: string[];
  onChange: (items: string[]) => void;
}

function FocusList({ title, hint, placeholder, items, onChange }: ListProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!draft.trim()) return;
    onChange([...items, draft.trim()]);
    setDraft("");
  };
  return (
    <fieldset className="settings-group">
      <legend>{title}</legend>
      <p className="settings-hint">{hint}</p>
      <ul className="focus-list">
        {items.map((item) => (
          <li key={item} className="focus-item">
            <span className="focus-item-text mono">{item}</span>
            <button
              type="button"
              className="button"
              aria-label={t("focus.settings.remove", { item })}
              onClick={() => onChange(items.filter((other) => other !== item))}
            >
              {t("focus.settings.removeShort")}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="focus-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className="settings-input"
          value={draft}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="button">
          {t("focus.settings.add")}
        </button>
      </form>
    </fieldset>
  );
}
