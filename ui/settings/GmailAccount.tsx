import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { gmailConnect, gmailDisconnect, gmailStatus } from "../api/gmail";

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

  return (
    <section className="settings-group" aria-label={t("gmail.title")}>
      <h3>{t("gmail.title")}</h3>
      <p>{address ? t("gmail.connected", { address }) : t("gmail.notConnected")}</p>
      {address ? (
        <button type="button" className="settings-button" disabled={busy} onClick={() => run(() => gmailDisconnect().then(() => null))}>
          {t("gmail.disconnect")}
        </button>
      ) : (
        <button type="button" className="settings-button" disabled={busy} onClick={() => run(gmailConnect)}>
          {busy ? t("gmail.waiting") : t("gmail.connect")}
        </button>
      )}
      {notice && (
        <p role="alert" className="settings-error">{t(`gmail.errors.${notice}`, { defaultValue: t("gmail.errors.failed") })}</p>
      )}
    </section>
  );
}
