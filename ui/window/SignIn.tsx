import { useTranslation } from "react-i18next";
import { Account } from "../settings/Account";
import "../settings/settings.css";
import { brandLogo, logoFor } from "./icons";
import "./signin.css";

const APPS = ["homefund", "nodex", "timelog", "wordbook", "meetings", "studyaid"];

/** RNF-05: signed out, the window is only this: Nexus and its apps on one side, the sign-in's two steps on the other. */
export function SignIn() {
  const { t } = useTranslation();
  return (
    <main className="sign-in">
      <section className="sign-in-brand">
        <div className="sign-in-name">
          <img className="sign-in-logo" src={brandLogo} alt="" />
          <span>{t("app.name")}</span>
        </div>
        <div>
          <h1 className="sign-in-headline">{t("window.signIn.headline")}</h1>
          <p className="sign-in-lead">{t("window.signIn.lead")}</p>
        </div>
        <div className="sign-in-apps">
          {APPS.map((id) => (
            <img key={id} src={logoFor(id)} alt={t(`${id}.name`, { defaultValue: id })} />
          ))}
        </div>
      </section>
      <section className="sign-in-form">
        <div className="sign-in-column">
          <Account />
          <p className="sign-in-note">{t("window.signIn.note")}</p>
        </div>
      </section>
    </main>
  );
}
