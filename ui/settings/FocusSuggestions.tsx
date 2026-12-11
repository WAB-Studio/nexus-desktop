import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { focusSuggestions, type Suggestion } from "../api/focus";
import "../common/common.css";

/** RF-59: the sites of the last 14 days from TimeLog, most time first; the person ticks which to block. Nothing while
 * TimeLog is off. */
export function FocusSuggestions({ blocked, onBlock }: { blocked: string[]; onBlock: (sites: string[]) => void }) {
  const { t } = useTranslation();
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>();
  const [ticked, setTicked] = useState<string[]>([]);

  useEffect(() => {
    focusSuggestions().then(setSuggestions, () => setSuggestions([]));
  }, []);

  if (!suggestions) return null;
  const open = suggestions.filter(({ domain }) => !blocked.includes(domain));
  const toggle = (domain: string, on: boolean) =>
    setTicked((list) => (on ? [...list, domain] : list.filter((other) => other !== domain)));
  const time = (seconds: number) => {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return minutes < 60
      ? t("focus.settings.minutes", { count: minutes })
      : t("focus.settings.hours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("focus.settings.suggestions")}</legend>
      {open.length === 0 ? (
        <p className="settings-hint">{t("focus.settings.noSuggestions")}</p>
      ) : (
        <ul className="focus-list">
          {open.map(({ domain, seconds, distraction }) => (
            <li key={domain} className="focus-item">
              <label className="settings-check focus-item-text">
                <input
                  type="checkbox"
                  className="check"
                  checked={ticked.includes(domain)}
                  onChange={(e) => toggle(domain, e.target.checked)}
                />
                <span className="mono">{domain}</span>
                {distraction && <span className="focus-tag">{t("focus.settings.distraction")}</span>}
              </label>
              <span className="settings-hint mono">{time(seconds)}</span>
            </li>
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <button
          type="button"
          className="button settings-button"
          disabled={ticked.length === 0}
          onClick={() => {
            onBlock(ticked);
            setTicked([]);
          }}
        >
          {t("focus.settings.block")}
        </button>
      )}
    </fieldset>
  );
}
