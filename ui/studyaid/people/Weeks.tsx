import showIcon from "@fluentui/svg-icons/icons/eye_20_regular.svg?raw";
import hideIcon from "@fluentui/svg-icons/icons/eye_off_20_regular.svg?raw";
import wonIcon from "@fluentui/svg-icons/icons/trophy_16_regular.svg?raw";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MyCommunity, PublicWeek, WeekRing } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Menu } from "../../common/Menu";
import { Capybara } from "../capybara/Capybara";
import { WIDE } from "../capybara/scenes";
import { ActionError } from "../common/ActionError";
import { Asks } from "../common/Asks";
import { api } from "../data/client";
import { WeekCard, WeekTracks } from "../home/WeekCard";
import { colorAt } from "../lib/trackColor";
import { useMyChange } from "./useCommunity";

/** Its tracks in the colors of a week: whoever reads it does not have the syllabus they are from. */
export const inColor = <T extends WeekRing["tracks"][number]>(week: { tracks: T[] }) => week.tracks.map((track, i) => ({ ...track, color: colorAt(i) }));

/** The home's, for a week met, behind what its card says. */
export const Oranges = ({ week }: { week: WeekRing }) => <Capybara scene="week" fills={WIDE} of={{ n: week.tracks.reduce((sum, { done }) => sum + done, 0), met: true }} label="" />;

/** Somebody's week as the others see it, each track in the color `color` gives it. `scene`: met, the capybara is behind it. */
export function TheirWeek(props: { week: PublicWeek | null; color: (track: string) => string; scene?: boolean; hidden?: boolean; actions?: ReactNode }) {
  const { week, color, scene, hidden, actions } = props;
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.community.week" });
  const behind = scene && week?.met;
  const label = week?.met && (
    <span className="chip chip-ok week-label">
      <Icon svg={wonIcon} small />
      {t("met")}
    </span>
  );
  return (
    <WeekCard week={week} label={label} hidden={hidden} actions={actions}>
      {week ? (
        <WeekTracks met={week.met} tracks={week.tracks.map((track) => ({ ...track, color: color(track.name) }))} bars={!behind} />
      ) : (
        <p className="view-message">{t("nothing")}</p>
      )}
      {behind && <Oranges week={week} />}
    </WeekCard>
  );
}

/** The student's own, which they hide or show; before they were ever asked, the question. Their pond has the capybara. */
export function MyWeek({ week, weekShown, color }: Pick<MyCommunity, "week" | "weekShown"> & { color: (track: string) => string }) {
  const { t } = useTranslation(["community", "translation"]);
  const say = (key: string) => t(`studyaid.view.community.${key}`, { ns: "translation" });
  const show = useMyChange(api.showWeek);
  if (weekShown === null) return <WeekNotice />;
  return (
    <TheirWeek
      week={week}
      color={color}
      hidden={!weekShown}
      actions={
        <>
          {!weekShown && (
            <span className="chip chip-neutral" title={say("week.hiddenMeans")}>
              {say("week.hidden")}
            </span>
          )}
          <Asks>
            <Menu
              label={t("people.actions")}
              disabled={show.isPending}
              items={[{ label: say(weekShown ? "hide" : "show"), icon: weekShown ? hideIcon : showIcon, onSelect: () => show.mutate(!weekShown) }]}
            />
          </Asks>
        </>
      }
    />
  );
}

/** For who was in the community before weeks were seen: nobody sees theirs until they answer. */
export function WeekNotice() {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.community" });
  const id = useId();
  const show = useMyChange(api.showWeek, { inline: true });
  return (
    <section className="panel week-notice" aria-labelledby={id}>
      <h2 id={id}>{t("week.ask")}</h2>
      <p>{t("week.sees")}</p>
      {show.error && <ActionError>{show.error.message}</ActionError>}
      <div className="week-notice-answers">
        <Asks>
          {[false, true].map((shown) => (
            <Button key={String(shown)} className="button" disabled={show.isPending} pending={show.isPending && show.variables === shown} onClick={() => show.mutate(shown)}>
              {t(shown ? "show" : "hide")}
            </Button>
          ))}
        </Asks>
      </div>
    </section>
  );
}
