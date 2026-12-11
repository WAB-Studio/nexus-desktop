import { useEffect, useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { login, logout, sendLoginCode, sessionStatus } from "../api/session";
import { ConnectedApps } from "./ConnectedApps";
import "./account.css";
import { Button } from "../common/Button";
import { Skeleton } from "../common/Skeleton";

/** RNF-05: the one sign-in for every app, with the Supabase emailed code. */
export function Account() {
  const { t } = useTranslation();
  // `undefined` while loading.
  const [signedInAs, setSignedInAs] = useState<string | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  // An i18n key under `settings.account.errors`.
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();

  useEffect(() => {
    sessionStatus().then(
      (status) => setSignedInAs(status.signedIn ? (status.email ?? "") : null),
      () => setSignedInAs(null),
    );
  }, []);

  // `failed` means something different on each step: a refused address, or a wrong or expired code.
  const run = async (action: () => Promise<void>, failed: string) => {
    // Enter pressed twice before the button turns off.
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      const code = errorCode(e);
      setError(code === "failed" ? failed : code);
    }
    setBusy(false);
  };

  const sendCode = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      await sendLoginCode(email.trim());
      setCodeSent(true);
    }, "not_sent");
  };

  const signIn = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const status = await login(email.trim(), code.trim());
      setSignedInAs(status.email ?? email.trim());
      setCode("");
      setCodeSent(false);
    }, "wrong_code");
  };

  const signOut = () =>
    run(async () => {
      await logout();
      setSignedInAs(null);
    }, "failed");

  if (signedInAs === undefined) return <Skeleton shape="lines" count={3} />;

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.account.title")}</legend>
      {signedInAs !== null ? (
        <>
          <div className="account-profile">
            <span className="account-avatar" aria-hidden>
              {signedInAs.charAt(0).toUpperCase()}
            </span>
            <span className="account-who">
              <span className="account-email">{signedInAs}</span>
              <span className="settings-hint">{t("settings.account.signedIn", { email: signedInAs })}</span>
            </span>
            <Button className="button button-small button-danger" pending={busy} onClick={signOut}>
              {t("settings.account.signOut")}
            </Button>
          </div>
          <ConnectedApps />
        </>
      ) : codeSent ? (
        <form className="account-step" onSubmit={signIn}>
          <p className="account-step-count mono">{t("settings.account.step", { step: 2 })}</p>
          <h2 className="account-step-title">{t("settings.account.checkEmail")}</h2>
          <p id={hintId} className="settings-hint">{t("settings.account.codeHint", { email: email.trim() })}</p>
          <label className="settings-field">
            {t("settings.account.code")}
            <input
              className="settings-input account-code mono"
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-describedby={hintId}
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <Button type="submit" className="settings-button button-primary account-submit" pending={busy}>
            {t("settings.account.signIn")}
          </Button>
          <button type="button" className="link account-other" disabled={busy} onClick={() => setCodeSent(false)}>
            {t("settings.account.otherEmail")}
          </button>
        </form>
      ) : (
        <form className="account-step" onSubmit={sendCode}>
          <p className="account-step-count mono">{t("settings.account.step", { step: 1 })}</p>
          <h2 className="account-step-title">{t("settings.account.signInTitle")}</h2>
          <p className="settings-hint">{t("settings.account.hint")}</p>
          <label className="settings-field">
            {t("settings.account.email")}
            <input
              className="settings-input"
              type="email"
              autoComplete="email"
              required
              // Signed out, Settings opens on this field (first run).
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <Button type="submit" className="settings-button button-primary account-submit" pending={busy}>
            {t("settings.account.sendCode")}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="settings-error">
          {t(`settings.account.errors.${error}`, { defaultValue: t("settings.account.errors.failed") })}
        </p>
      )}
    </fieldset>
  );
}
