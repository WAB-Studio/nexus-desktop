import { useTranslation } from "react-i18next";
import type { Effort } from "../../api/meetingsSettings";
import { PageError } from "./Error";
import { usePrefs } from "./usePrefs";

const EFFORTS: Effort[] = ["high", "medium", "low"];

/** Settings › Meetings › Summaries, as Meeting Transcriber's: what happens after a meeting (RF-30), which Claude model
 * summarises and how hard it thinks. */
export function Summaries() {
  const { t } = useTranslation();
  const { view, error, saved, change } = usePrefs();
  if (!view) return <PageError code={error} />;
  const model = (id: string) => t(`settings.models.${id}`, { defaultValue: id });
  return (
    <section className="settings-group" aria-label={t("meetingsSettings.pages.summaries")}>
      <h2>{t("meetingsSettings.summaries.title")}</h2>
      <PageError code={error} saved={saved} />
      <fieldset className="settings-field">
        <legend>{t("meetingsSettings.summaries.after")}</legend>
        {(["automatic", "ask"] as const).map((after) => (
          <label key={after} className="settings-check">
            <input
              type="radio"
              name="after-meeting"
              checked={view.settings.afterMeeting === after}
              onChange={() => change({ afterMeeting: after })}
            />
            {t(`meetingsSettings.summaries.afterOptions.${after}`)}
          </label>
        ))}
      </fieldset>
      <label className="settings-field">
        {t("meetingsSettings.summaries.model")}
        <select
          className="settings-input"
          aria-describedby="summary-model-help"
          value={view.settings.summaryModel ?? view.defaultSummaryModel}
          onChange={(e) =>
            change({ summaryModel: e.target.value === view.defaultSummaryModel ? null : e.target.value })
          }
        >
          {view.summaryModels.map((id) => (
            <option key={id} value={id}>
              {model(id)}
            </option>
          ))}
        </select>
      </label>
      {/* Outside the label, so the list's name stays short; read as its description. */}
      <p id="summary-model-help" className="settings-hint">
        {t("meetingsSettings.summaries.modelHelp")}
      </p>
      <label className="settings-field">
        {t("meetingsSettings.summaries.effort")}
        <select
          className="settings-input"
          value={view.settings.summaryEffort}
          onChange={(e) => change({ summaryEffort: e.target.value as Effort })}
        >
          {EFFORTS.map((effort) => (
            <option key={effort} value={effort}>
              {t(`meetingsSettings.summaries.efforts.${effort}`)}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}
