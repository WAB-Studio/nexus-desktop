import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import mail from "@fluentui/svg-icons/icons/mail_20_regular.svg?raw";
import { gmailConnect, gmailDisconnect, gmailStatus } from "../api/gmail";
import { Button } from "../common/Button";

// RF-14: the Gmail account whose receipts go to HomeFund's Inbox.
export function GmailAccount() {
  const { t } = useTranslation();
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    gmailStatus()
      .then(setAddress)
      .catch((error) => setNotice(errorCode(error)));
  }, []);

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setNotice(null);
    try {
      setAddress(await action());
    } catch (error) {
      setNotice(errorCode(error));
    }
    setBusy(false);
  };

  // A row of Settings › Account: the mail icon, what it does, and Connect or Disconnect.
  return (
    <div className="account-gmail" role="group" aria-label={t("gmail.title")}>
      <span className="account-app-icon" aria-hidden dangerouslySetInnerHTML={{ __html: mail }} />
      <span className="account-who">
        <span className="account-app-name">{t("gmail.title")}</span>
        <span className="settings-hint">{address ? t("gmail.connected", { address }) : t("gmail.notConnected")}</span>
        {notice && (
          <span role="alert" className="settings-error">
            {t(`gmail.errors.${notice}`, { defaultValue: t("gmail.errors.failed") })}
          </span>
        )}
      </span>
      {address ? (
        <Button className="button button-small" pending={busy} onClick={() => run(() => gmailDisconnect().then(() => null))}>
          {t("gmail.disconnect")}
        </Button>
      ) : (
        <Button className="button button-small button-primary" pending={busy} onClick={() => run(gmailConnect)}>
          {busy ? t("gmail.waiting") : t("gmail.connect")}
        </Button>
      )}
    </div>
  );
}
