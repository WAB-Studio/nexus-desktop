import { useTranslation } from "react-i18next";
import { Capybara } from "../capybara/Capybara";

/** The work the server does not have yet; `raft`, minded by the capybara. */
export function Unsent({ count, raft }: { count: number; raft: boolean }) {
  const { t } = useTranslation();
  return (
    <section className="panel home-unsent rise">
      {raft && <Capybara scene="raft" count={count} label="" />}
      <p>{t("studyaid.view.unsent", { count })}</p>
    </section>
  );
}
