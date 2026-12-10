import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PageError } from "./Error";
import { usePrefs } from "./usePrefs";

/** Settings › Meetings › General. Meeting Transcriber's language and theme are Nexus's own here (Settings ›
 * General); what is left is where other apps read the meetings from. */
export function General() {
  const { t } = useTranslation();
  const { view, error } = usePrefs();
  const [copied, setCopied] = useState(false);
  return (
    <section className="settings-group" aria-label={t("meetingsSettings.pages.general")}>
      <h3>{t("meetingsSettings.general.title")}</h3>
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
  );
}
