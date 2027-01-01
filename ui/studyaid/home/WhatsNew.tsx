import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Capybara } from "../capybara/Capybara";

/** What is new in studyAid, until it is closed; `brought`, by the capybara. */
export function WhatsNew({ lines, brought, onClose }: { lines: string[] | undefined; brought: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  if (!lines) return null;
  return (
    <section className="panel home-new rise" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("studyaid.view.whatsNew.title")}</h2>
        <Button className="button button-small button-ghost button-icon" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}>
          <Icon svg={dismissIcon} small />
        </Button>
      </div>
      {brought && (
        <div className="capybara-beside">
          <Capybara scene="box" />
        </div>
      )}
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
