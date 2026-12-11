import { useState } from "react";
import { useTranslation } from "react-i18next";
import { acceptTerms, quit } from "../api/consent";
import { ActionButton } from "../common/Button";
import { termsValues } from "./terms";
import "./consent.css";

const CLAUSES = Array.from({ length: 16 }, (_, i) => `c${i + 1}`);

/** RF-64: shown once, before anything else, until the Terms are accepted. */
export function Consent({ version, onAccepted }: { version: number; onAccepted: () => void }) {
  const { t, i18n } = useTranslation();
  const [failed, setFailed] = useState(false);
  const values = termsValues(i18n.language);
  const accept = () => acceptTerms(version).then(onAccepted, () => setFailed(true));
  return (
    <main className="consent">
      <div className="consent-column">
        <h1 className="consent-title">{t("consent.title")}</h1>
        {CLAUSES.map((id) => (
          <section key={id}>
            <h2 className="consent-heading">{t(`consent.clauses.${id}.title`)}</h2>
            {t(`consent.clauses.${id}.body`, values)
              .split("\n\n")
              .map((paragraph) => (
                <p key={paragraph} className="consent-body">
                  {paragraph}
                </p>
              ))}
          </section>
        ))}
        {failed && <p role="alert">{t("consent.failed")}</p>}
        <div className="consent-actions">
          <ActionButton className="button" action={quit}>
            {t("consent.quit")}
          </ActionButton>
          <ActionButton className="button button-primary" action={accept}>
            {t("consent.accept")}
          </ActionButton>
        </div>
      </div>
    </main>
  );
}
