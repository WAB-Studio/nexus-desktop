import { useTranslation } from "react-i18next";
import { DeepgramKey } from "../../settings/DeepgramKey";
import { useTestMcp } from "../../testing/useTestMcp";
import { PageError } from "./Error";
import { useDollars, usePrefs } from "./usePrefs";
import { Picker } from "../Picker";

/** Settings › Meetings › Deepgram, as Meeting Transcriber's: the key (credential store only), the language of
 * detected meetings, the model and what an hour costs. */
export function Deepgram() {
  const { t } = useTranslation();
  const { view, error, saved, change } = usePrefs();
  const dollars = useDollars();
  // A test run's meetings go to the fake Deepgram, key or not (R3-11).
  const testing = useTestMcp()?.on ?? false;
  return (
    <>
      <DeepgramKey />
      {view && (
        <section className="settings-group" aria-label={t("meetingsSettings.pages.deepgram")}>
          {testing && <p className="settings-hint">{t("meetingsSettings.deepgram.testing")}</p>}
          <PageError code={error} saved={saved} />
          <label className="settings-field">
            {t("meetingsSettings.deepgram.language")}
            <Picker
              label={t("meetingsSettings.deepgram.language")}
              describedBy="deepgram-language-help"
              value={view.settings.language ?? ""}
              onChange={(value) => change({ language: value || null })}
              choices={[
                { value: "", label: t("meetingsSettings.deepgram.languages.multi") },
                { value: "es", label: t("meetingsSettings.deepgram.languages.es") },
                { value: "en", label: t("meetingsSettings.deepgram.languages.en") },
              ]}
            />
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
