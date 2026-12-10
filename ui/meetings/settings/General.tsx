import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PageError } from "./Error";
import { usePrefs } from "./usePrefs";
import { YourName } from "./YourName";

/** Settings › Meetings › General: your name, as Meeting Transcriber's; its language and theme are Nexus's own here
 * (Settings › General); the context before recording (RF-44); and where other apps read the meetings
 * from. */
export function General() {
  const { t } = useTranslation();
  const { view, error, change } = usePrefs();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <YourName />
      {view && (
        <section className="settings-group" aria-label={t("meetingsSettings.general.brief")}>
          <label className="settings-check">
            <input
              type="checkbox"
              role="switch"
              aria-describedby="meeting-brief-help"
              checked={view.settings.brief}
              onChange={(e) => change({ brief: e.target.checked })}
            />
            {t("meetingsSettings.general.brief")}
          </label>
          <p id="meeting-brief-help" className="settings-hint">
            {t("meetingsSettings.general.briefHelp")}
          </p>
        </section>
      )}
      <section className="settings-group" aria-label={t("meetingsSettings.general.mcp")}>
        <p className="settings-hint">{t("meetingsSettings.general.app")}</p>
        <PageError code={error} />
        {view && (
          <div className="settings-field">
            {t("meetingsSettings.general.mcp")}
            <div className="settings-row">
              <code>{view.mcpUrl}</code>
              <button
                type="button"
                className="settings-button"
                onClick={() => navigator.clipboard.writeText(view.mcpUrl).then(() => setCopied(true))}
              >
                {t(copied ? "meetingsSettings.general.copied" : "meetingsSettings.general.copy")}
              </button>
            </div>
            <p className="settings-hint">{t("meetingsSettings.general.mcpHelp")}</p>
          </div>
        )}
      </section>
    </>
  );
}
