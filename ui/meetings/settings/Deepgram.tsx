import { useTranslation } from "react-i18next";
import { setDeepgramKey } from "../../api/meetings";
import { DeepgramKey } from "../../settings/DeepgramKey";
import { useTestMcp } from "../../testing/useTestMcp";
import { PageError } from "./Error";
import { useDollars, usePrefs } from "./usePrefs";

/** Settings › Meetings › Deepgram, as Meeting Transcriber's: the key (credential store only), the language of
 * detected meetings, the model and what an hour costs. */
export function Deepgram() {
  const { t } = useTranslation();
  const { view, error, saved, change, reload } = usePrefs();
  const dollars = useDollars();
  // A test run's meetings go to the fake Deepgram, key or not (R3-11).
  const testing = useTestMcp()?.on ?? false;
  return (
    <>
      <DeepgramKey onSaved={reload} />
      {view && (
        <section className="settings-group" aria-label={t("meetingsSettings.pages.deepgram")}>
          <div className="settings-row">
            <span className="settings-hint">
              {t(
                testing
                  ? "meetingsSettings.deepgram.testing"
                  : view.hasDeepgramKey
                    ? "meetingsSettings.deepgram.keyKept"
                    : "meetingsSettings.deepgram.noKey",
              )}
            </span>
            {view.hasDeepgramKey && !testing && (
              <button type="button" className="settings-button" onClick={() => setDeepgramKey("").then(reload)}>
                {t("meetingsSettings.deepgram.removeKey")}
              </button>
            )}
          </div>
          <PageError code={error} saved={saved} />
          <label className="settings-field">
            {t("meetingsSettings.deepgram.language")}
            <select
              className="settings-input"
              aria-describedby="deepgram-language-help"
              value={view.settings.language ?? ""}
              onChange={(e) => change({ language: e.target.value || null })}
            >
              <option value="">{t("meetingsSettings.deepgram.languages.multi")}</option>
              <option value="es">{t("meetingsSettings.deepgram.languages.es")}</option>
              <option value="en">{t("meetingsSettings.deepgram.languages.en")}</option>
            </select>
          </label>
          {/* Outside the label, so the list's name stays short; read as its description. */}
          <p id="deepgram-language-help" className="settings-hint">
            {t("meetingsSettings.deepgram.languageHelp")}
          </p>
          <p className="settings-hint">{t("meetingsSettings.deepgram.model", { model: view.deepgramModel })}</p>
          <p className="settings-hint">
            {t("meetingsSettings.deepgram.cost", {
              one: dollars(view.hourMicros),
              mixed: dollars(view.hourMixedMicros),
            })}
          </p>
        </section>
      )}
    </>
  );
}
