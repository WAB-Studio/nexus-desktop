import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { login, logout, sendLoginCode, sessionStatus } from "../api/session";
import { ActionButton } from "../common/Button";
import { forgetKept } from "../common/kept";
import { Skeleton } from "../common/Skeleton";
import { AccountError, SignInSteps } from "./SignInSteps";

/** RNF-05: the one sign-in for every app, with the Supabase emailed code. */
export function Account() {
  const { t } = useTranslation();
  // `undefined` while loading.
  const [signedInAs, setSignedInAs] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    sessionStatus().then(
      (status) => setSignedInAs(status.signedIn ? (status.email ?? "") : null),
      () => setSignedInAs(null),
    );
  }, []);

  const signIn = async (email: string, code: string) => {
    const status = await login(email, code);
    setSignedInAs(status.email ?? email);
  };
  // It ends the session of every device, so without an answer nothing is signed out and it can be tried again.
  const signOut = async () => {
    setError(null);
    try {
      await logout();
      forgetKept();
      setSignedInAs(null);
    } catch (e) {
      setError(errorCode(e));
    }
  };

  if (signedInAs === undefined) return <Skeleton shape="lines" count={3} />;

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.account.title")}</legend>
      {signedInAs === null ? (
        <SignInSteps sendCode={sendLoginCode} login={signIn} />
      ) : (
        <div className="account-profile">
          <span className="account-avatar" aria-hidden>
            {signedInAs.charAt(0).toUpperCase()}
          </span>
          <span className="account-who">
            <span className="account-email">{signedInAs}</span>
            <span className="settings-hint">{t("settings.account.signedIn", { email: signedInAs })}</span>
          </span>
          <ActionButton className="button button-small button-danger" action={signOut}>
            {t("settings.account.signOut")}
          </ActionButton>
        </div>
      )}
      <AccountError code={error} />
    </fieldset>
  );
}
