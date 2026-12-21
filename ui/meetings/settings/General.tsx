import { useTranslation } from "react-i18next";
import { Copy } from "../../common/Copy";
import { ChromeExtension } from "./ChromeExtension";
import { PageError } from "./Error";
import { Notifications } from "./Notifications";
import { usePrefs } from "./usePrefs";
import { YourName } from "./YourName";

/** Meetings ⚙ › General: your name, as Meeting Transcriber's (its language and theme are Nexus's own Settings ›
 * General); the notifications; the Chrome extension (RF-75); and where other apps read the meetings from. */
export function General() {
  const { t } = useTranslation();
  const { view, error } = usePrefs();
  const copyRow = (which: "url" | "key", text: string) => (
    <div className="settings-row">
      <code>{text}</code>
      <Copy text={text} label={t(`meetingsSettings.general.copy_${which}`)} />
    </div>
  );
  return (
    <>
      <YourName />
      <Notifications />
      <ChromeExtension />
      <section className="settings-group" aria-label={t("meetingsSettings.general.mcp")}>
        <PageError code={error} />
        {view && (
          <div className="settings-field">
            {t("meetingsSettings.general.mcp")}
            {copyRow("url", view.mcpUrl)}
            {t("meetingsSettings.general.mcpKey")}
            {view.mcpKey ? copyRow("key", view.mcpKey) : <PageError code="mcp_key" />}
          </div>
        )}
      </section>
    </>
  );
}
