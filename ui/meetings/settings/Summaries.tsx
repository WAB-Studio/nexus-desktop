import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import { testMeetingSummaries, type AfterMeeting, type Effort } from "../../api/meetingsSettings";
import { PageError } from "./Error";
import { usePrefs } from "./usePrefs";

const EFFORTS: Effort[] = ["high", "medium", "low"];
const AFTER: AfterMeeting[] = ["automatic", "transcribe_only", "ask", "nothing"];

/** Settings › Meetings › Summaries, as Meeting Transcriber's: what happens after a meeting (RF-30), which Claude model
 * summarises, how hard it thinks, whether it suggests labels, and a test that Claude answers. */
export function Summaries() {
  const { t } = useTranslation();
  const { view, error, saved, change } = usePrefs();
  // MT's Test: null untried, "testing", "ok" or why it failed.
  const [test, setTest] = useState<string | null>(null);
  if (!view) return <PageError code={error} />;
  const model = (id: string) => t(`settings.models.${id}`, { defaultValue: id });
  const runTest = () => {
    setTest("testing");
    testMeetingSummaries().then(
      () => setTest("ok"),
      (e) => setTest(errorCode(e)),
    );
  };
  return (
    <section className="settings-group" aria-label={t("meetingsSettings.pages.summaries")}>
      <h2>{t("meetingsSettings.summaries.title")}</h2>
      <PageError code={error} saved={saved} />
      <fieldset className="settings-field">
        <legend>{t("meetingsSettings.summaries.after")}</legend>
        {AFTER.map((after) => (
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
      <div className="settings-row">
        <button type="button" className="settings-button" disabled={test === "testing"} onClick={runTest}>
          {t("meetingsSettings.summaries.test")}
        </button>
        {test && (
          <span role="status" className={test === "ok" || test === "testing" ? "settings-hint" : "settings-error"}>
            {t(`meetingsSettings.summaries.tested.${test}`, {
              defaultValue: t("meetingsSettings.summaries.tested.failed"),
            })}
          </span>
        )}
      </div>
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
      <label className="settings-check">
        <input
          type="checkbox"
          role="switch"
          aria-describedby="suggest-labels-help"
          checked={view.settings.suggestLabels}
          onChange={(e) => change({ suggestLabels: e.target.checked })}
        />
        {t("meetingsSettings.summaries.suggestLabels")}
      </label>
      <p id="suggest-labels-help" className="settings-hint">
        {t("meetingsSettings.summaries.suggestLabelsHelp")}
      </p>
    </section>
  );
}
