import { useTranslation } from "react-i18next";
import { Capybara } from "../capybara/Capybara";

/** The work the server does not have yet, minded on a raft. */
export function Unsent({ count }: { count: number }) {
  const { t } = useTranslation();
  return (
    <section className="panel home-unsent rise">
      <Capybara scene="raft" count={count} label="" />
      <p>{t("studyaid.view.unsent", { count })}</p>
    </section>
  );
}
