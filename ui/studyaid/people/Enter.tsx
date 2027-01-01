import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MyCommunity } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Capybara } from "../capybara/Capybara";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";
import { useMyChange } from "./useCommunity";
import "./water.css";

/** Two of no one in particular. */
const TWO = { seats: [{ initials: "" }, { initials: "" }] };

/** The way into the community: what the others will see and what they never do, with their paths, each of which may be hidden. */
export function Enter({ tracks }: Pick<MyCommunity, "tracks">) {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.community.enter" });
  const id = useId();
  const [hidden, setHidden] = useState(() => tracks.filter((each) => each.hidden).map(({ track }) => track));
  const enter = useMyChange(async () => {
    // Entering only hides: one hidden before is shown on its own.
    for (const { track, hidden: was } of tracks) if (was && !hidden.includes(track)) await api.hidePath(track, false);
    return api.enterCommunity(hidden);
  }, { inline: true });
  return (
    <section className="panel enter" aria-labelledby={id}>
      <Capybara scene="together" of={TWO} phase="float" label="" />
      <h2 id={id}>{t("title")}</h2>
      <p>
        {t("sees")} {t("never")}
      </p>
      <p>{t("line")}</p>
      {tracks.length > 0 && (
        <fieldset>
          <legend>{t("paths")}</legend>
          {tracks.map(({ track, card }) => (
            <label key={track}>
              <input
                type="checkbox"
                className="check"
                checked={!hidden.includes(track)}
                onChange={({ target }) => setHidden(target.checked ? hidden.filter((each) => each !== track) : [...hidden, track])}
              />
              {card.name}
            </label>
          ))}
        </fieldset>
      )}
      <p className="enter-later">{t("later")}</p>
      {enter.error && <ActionError>{enter.error.message}</ActionError>}
      <Button className="button button-primary" pending={enter.isPending} onClick={() => enter.mutate()}>
        {t("button")}
      </Button>
    </section>
  );
}
