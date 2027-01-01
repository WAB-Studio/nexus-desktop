import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { closeWhatsNew, whatsNew } from "../../api/studyaid";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";

/** After an update, what is new in studyAid in this version, until it is closed: its list in the texts, if it has one. */
export function WhatsNew({ onClosed }: { onClosed: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => void whatsNew().then(setVersion, () => {}), []);
  const versions = t("studyaid.view.whatsNew.versions", { returnObjects: true }) as Record<string, string[]>;
  const lines = version && versions[version];
  if (!lines) return null;
  return (
    <section className="panel home-new rise" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("studyaid.view.whatsNew.title")}</h2>
        <Button
          className="button button-small button-ghost button-icon"
          aria-label={t("common.close")}
          title={t("common.close")}
          onClick={() => {
            setVersion(null);
            onClosed();
            closeWhatsNew().catch(() => {});
          }}
        >
          <Icon svg={dismissIcon} small />
        </Button>
      </div>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
