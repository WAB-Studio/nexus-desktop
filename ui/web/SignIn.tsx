import { useTranslation } from "react-i18next";
import logo from "../assets/logos/nexus.svg";
import { SignInSteps } from "../settings/SignInSteps";
import "../settings/settings.css";
import "../window/signin.css";
import { login, sendLoginCode } from "./session";

/** Signed out, the page is only this. */
export function SignIn() {
  const { t } = useTranslation();
  return (
    <main className="sign-in">
      <section className="sign-in-form">
        <div className="sign-in-column">
          <div className="sign-in-name">
            <img className="sign-in-logo" src={logo} alt="" />
            <span>{t("app.name")}</span>
          </div>
          <SignInSteps sendCode={sendLoginCode} login={login} />
        </div>
      </section>
    </main>
  );
}
