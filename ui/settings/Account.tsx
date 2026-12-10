import { useEffect, useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { login, logout, sendLoginCode, sessionStatus } from "../api/session";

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

  if (signedInAs === undefined) return null;

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.account.title")}</legend>
      {signedInAs !== null ? (
        <div className="settings-row">
          <span>{t("settings.account.signedIn", { email: signedInAs })}</span>
          <button type="button" className="settings-button" disabled={busy} onClick={signOut}>
            {t("settings.account.signOut")}
          </button>
        </div>
      ) : codeSent ? (
        <form className="settings-field" onSubmit={signIn}>
          <label className="settings-field">
            {t("settings.account.code")}
            <input
              className="settings-input"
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
          <p id={hintId} className="settings-hint">{t("settings.account.codeHint", { email: email.trim() })}</p>
          <div className="settings-row">
            <button type="submit" className="settings-button button-primary" disabled={busy}>
              {t("settings.account.signIn")}
            </button>
            <button type="button" className="settings-button" disabled={busy} onClick={() => setCodeSent(false)}>
              {t("settings.account.otherEmail")}
            </button>
          </div>
        </form>
      ) : (
        <form className="settings-field" onSubmit={sendCode}>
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
          <div className="settings-row">
            <button type="submit" className="settings-button button-primary" disabled={busy}>
              {t("settings.account.sendCode")}
            </button>
          </div>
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
