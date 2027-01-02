import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Capybara } from "../capybara/Capybara";
import { ActionError } from "../common/ActionError";
import { Asks } from "../common/Asks";
import { api } from "../data/client";
import { useMyChange } from "./useCommunity";
import "./water.css";

/** Two of no one in particular. */
const TWO = { seats: [{ initials: "" }, { initials: "" }] };

/** The way into the community: what the others will see and what they never do. Entering is the answer. */
export function Enter() {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.community.enter" });
  const id = useId();
  const enter = useMyChange(() => api.enterCommunity(true), { inline: true });
  return (
    <section className="panel enter" aria-labelledby={id}>
      <Capybara scene="together" of={TWO} phase="float" label="" />
      <h2 id={id}>{t("title")}</h2>
      <p>{t("sees")}</p>
      {enter.error && <ActionError>{enter.error.message}</ActionError>}
      <Asks>
        <Button className="button button-primary" pending={enter.isPending} onClick={() => enter.mutate()}>
          {t("button")}
        </Button>
      </Asks>
    </section>
  );
}
