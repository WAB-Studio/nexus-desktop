import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { login, logout, sendLoginCode, sessionStatus } from "../api/session";
import { Button } from "../common/Button";
import { forgetKept } from "../common/kept";
import { Skeleton } from "../common/Skeleton";
import { AccountError, SignInSteps } from "./SignInSteps";

/** The last signing out. It is over here at once, and what is told of the other devices comes later, when the sign-in is
 * already in this one's place. */
let leaving: Promise<void> = Promise.resolve();
const LEFT_OPEN = { unavailable: "others_open" };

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
    leaving = Promise.resolve();
    setSignedInAs(status.email ?? email);
  };
  useEffect(() => {
    let current = true;
    leaving.catch((e) => current && setError(LEFT_OPEN[errorCode(e) as keyof typeof LEFT_OPEN] ?? errorCode(e)));
    return () => {
      current = false;
    };
  }, [signedInAs]);
  const signOut = () => {
    leaving = logout();
    forgetKept();
    setSignedInAs(null);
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
          <Button className="button button-small button-danger" onClick={signOut}>
            {t("settings.account.signOut")}
          </Button>
        </div>
      )}
      <AccountError code={error} />
    </fieldset>
  );
}
