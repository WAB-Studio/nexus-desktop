import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import mail from "@fluentui/svg-icons/icons/mail_20_regular.svg?raw";
import { errorCode } from "../api/errors";
import { gmailAccounts, gmailAdd, gmailRemove, type GmailAccount } from "../api/gmail";
import i18n from "../i18n";

const REFRESH_MS = 10_000;

/** An account's chip, here and in the Sync view. */
export function accountState({ readMs, error }: GmailAccount): ["ok" | "wait" | "fail", string] {
  if (error === "sign_in_required") return ["fail", "reconnect"];
  if (error) return ["fail", "failing"];
  return readMs === null ? ["wait", "waiting"] : ["ok", "ok"];
}

/** «hace 5 min», in the UI language. */
export function ago(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  const format = new Intl.RelativeTimeFormat(i18n.language, { style: "short" });
  if (minutes < 60) return format.format(-Math.max(minutes, 1), "minute");
  if (minutes < 24 * 60) return format.format(-Math.round(minutes / 60), "hour");
  return format.format(-Math.round(minutes / (24 * 60)), "day");
}

/** The accounts, read again every few seconds: the reader sends no events. */
export function useGmailAccounts(): [GmailAccount[], string | null, () => Promise<void>] {
  const [accounts, setAccounts] = useState<GmailAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    gmailAccounts().then(
      (accounts) => {
        setAccounts(accounts ?? []);
        setError(null);
      },
      (e) => setError(errorCode(e)),
    );
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
  return [accounts, error, load];
}

// RF-14: the Gmail accounts whose receipts go to HomeFund's Inbox.
export function GmailAccounts() {
  const { t } = useTranslation();
  const [accounts, loadError, load] = useGmailAccounts();
  // What is running: `add`, or `reconnect:` / `remove:` and the address.
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const error = notice ?? loadError;

  const run = async (key: string, action: () => Promise<unknown>) => {
    setPending(key);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setNotice(errorCode(e));
    }
    setPending(null);
    await load();
  };

  return (
    <div className="account-gmail" role="group" aria-label={t("gmail.title")}>
      <span className="account-app-icon" aria-hidden dangerouslySetInnerHTML={{ __html: mail }} />
      <div className="account-who">
        <span className="account-app-name">{t("gmail.title")}</span>
        <span className="settings-hint">{t(accounts.length > 0 ? "gmail.connected" : "gmail.notConnected")}</span>
        {accounts.length > 0 && (
          <ul className="gmail-accounts">
            {accounts.map((account) => {
              const [tone, state] = accountState(account);
              return (
                <li key={account.address} className="gmail-account">
                  <span className="account-who">
                    <span className="account-email">{account.address}</span>
                    <span className="settings-hint">
                      {account.readMs === null ? t("gmail.notRead") : t("gmail.read", { ago: ago(account.readMs) })}
                    </span>
                  </span>
                  <span className={`chip chip-${tone}`}>{t(`gmail.state.${state}`)}</span>
                  {state === "reconnect" && (
                    <button
                      type="button"
                      className="button button-small button-primary"
                      disabled={pending !== null}
                      onClick={() => run(`reconnect:${account.address}`, gmailAdd)}
                    >
                      {pending === `reconnect:${account.address}` ? t("gmail.waiting") : t("gmail.reconnect")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-small"
                    disabled={pending !== null}
                    aria-label={t("gmail.removeLabel", { address: account.address })}
                    onClick={() => run(`remove:${account.address}`, () => gmailRemove(account.address))}
                  >
                    {pending === `remove:${account.address}` ? t("gmail.removing") : t("gmail.remove")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {error && (
          <span role="alert" className="settings-error">
            {t(`gmail.errors.${error}`, { defaultValue: t("gmail.errors.failed") })}
          </span>
        )}
        <span>
          <button
            type="button"
            className="button button-small button-primary"
            disabled={pending !== null}
            onClick={() => run("add", gmailAdd)}
          >
            {pending === "add" ? t("gmail.waiting") : t(accounts.length > 0 ? "gmail.add" : "gmail.connect")}
          </button>
        </span>
      </div>
    </div>
  );
}
