import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import { chromeExtensionFolder, openChromeExtensionFolder } from "../../api/meetingsSettings";
import { ActionButton } from "../../common/Button";
import { Copy } from "../../common/Copy";
import { PageError } from "./Error";

/** RF-75: where the Chrome extension that records one tab is, and its one install step. */
export function ChromeExtension() {
  const { t } = useTranslation();
  const [folder, setFolder] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(errorCode(e));
  useEffect(() => {
    chromeExtensionFolder().then(setFolder, fail);
  }, []);
  return (
    <section className="settings-group" aria-label={t("meetingsSettings.general.chrome")}>
      <h2>{t("meetingsSettings.general.chrome")}</h2>
      <PageError code={error} />
      <p className="settings-hint">{t("meetingsSettings.general.chromeStep")}</p>
      {folder && (
        <div className="settings-row">
          <code>{folder}</code>
          <Copy text={folder} label={t("meetingsSettings.general.copyFolder")} />
        </div>
      )}
      <div className="settings-row">
        <ActionButton className="settings-button" action={() => openChromeExtensionFolder().catch(fail)}>
          {t("meetingsSettings.general.openFolder")}
        </ActionButton>
      </div>
    </section>
  );
}
