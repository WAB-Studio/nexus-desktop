import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Copilot } from "./Copilot";
import { PageError } from "./Error";
import { usePrefs } from "./usePrefs";
import { YourName } from "./YourName";

/** Settings › Meetings › General: your name, as Meeting Transcriber's; its language and theme are Nexus's own here
 * (Settings › General); and where other apps read the meetings from. */
export function General() {
  const { t } = useTranslation();
  const { view, error } = usePrefs();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <YourName />
      <Copilot />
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
