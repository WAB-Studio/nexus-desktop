import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { Button } from "../common/Button";
import "./account.css";

/** RNF-05: the sign-in's two steps, the email and the code sent to it. Each way in says how; what fails, by its code. */
export function SignInSteps({ sendCode, login }: { sendCode: (email: string) => Promise<unknown>; login: (email: string, code: string) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  // An i18n key under `settings.account.errors`.
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();

  // `failed` means something different on each step: a refused address, or a wrong or expired code.
  const step = (action: () => Promise<unknown>, failed: string) => async (event: FormEvent) => {
    event.preventDefault();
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

  return (
    <>
      {codeSent ? (
        <form className="account-step" onSubmit={step(() => login(email.trim(), code.trim()), "wrong_code")}>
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
        <form className="account-step" onSubmit={step(() => sendCode(email.trim()).then(() => setCodeSent(true)), "not_sent")}>
          <p className="account-step-count mono">{t("settings.account.step", { step: 1 })}</p>
          <h2 className="account-step-title">{t("settings.account.signInTitle")}</h2>
          <label className="settings-field">
            {t("settings.account.email")}
            <input
              className="settings-input"
              type="email"
              autoComplete="email"
              required
              // Signed out, the sign-in opens on this field.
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
      <AccountError code={error} />
    </>
  );
}

export function AccountError({ code }: { code: string | null }) {
  const { t } = useTranslation();
  return (
    code && (
      <p role="alert" className="settings-error">
        {t(`settings.account.errors.${code}`, { defaultValue: t("settings.account.errors.failed") })}
      </p>
    )
  );
}
