import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import { testMeetingSummaries, type AfterMeeting, type Effort } from "../../api/meetingsSettings";
import { PageError } from "./Error";
import { Nodex } from "./Nodex";
import { usePrefs } from "./usePrefs";
import { Picker } from "../../common/Picker";
import { RadioGroup } from "../../common/RadioGroup";
import { Switch } from "../../common/Switch";

const EFFORTS: Effort[] = ["high", "medium", "low"];
const AFTER: AfterMeeting[] = ["automatic", "transcribe_only", "ask", "nothing"];

/** Meetings ⚙ › Summaries, as Meeting Transcriber's: what happens after a meeting (RF-30), which Claude model
 * summarises, how hard it thinks, whether it suggests labels, a test that Claude answers; then the notes in Nodex. */
export function Summaries() {
  const { t } = useTranslation();
  // One for both groups: each change sends the whole settings back.
  const prefs = usePrefs();
  const { view, error, saved, change } = prefs;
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
    <>
    <section className="settings-group" aria-label={t("meetingsSettings.pages.summaries")}>
      <PageError code={error} saved={saved} />
      <div className="settings-field">
        {t("meetingsSettings.summaries.after")}
        <RadioGroup
          label={t("meetingsSettings.summaries.after")}
          value={view.settings.afterMeeting}
          onChange={(afterMeeting) => change({ afterMeeting })}
          choices={AFTER.map((after) => ({ value: after, label: t(`meetingsSettings.summaries.afterOptions.${after}`) }))}
        />
      </div>
      <label className="settings-field">
        {t("meetingsSettings.summaries.model")}
        <Picker
          label={t("meetingsSettings.summaries.model")}
          value={view.settings.summaryModel ?? view.defaultSummaryModel}
          onChange={(value) => change({ summaryModel: value === view.defaultSummaryModel ? null : value })}
          choices={view.summaryModels.map((id) => ({ value: id, label: model(id) }))}
        />
      </label>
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
        <Picker
          label={t("meetingsSettings.summaries.effort")}
          value={view.settings.summaryEffort}
          onChange={(value) => change({ summaryEffort: value as Effort })}
          choices={EFFORTS.map((effort) => ({ value: effort, label: t(`meetingsSettings.summaries.efforts.${effort}`) }))}
        />
      </label>
      <Switch
        label={t("meetingsSettings.summaries.suggestLabels")}
        checked={view.settings.suggestLabels}
        onChange={(suggestLabels) => change({ suggestLabels })}
      />
    </section>
    <Nodex prefs={prefs} />
    </>
  );
}
