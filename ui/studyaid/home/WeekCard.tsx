import metIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import { useId, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import type { PublicWeek } from "studyaid-client/community";
import { Icon } from "../../common/Icon";
import { Bar } from "../curriculum/Progress";
import { WeekRing } from "./WeekRing";

/** A week, the student's or somebody else's: its days, and under them what there is of it. `label`: beside its title;
 * `actions`: at the end of its header; `hidden`: nobody else sees it. */
export function WeekCard(props: { week?: Pick<PublicWeek, "weekStart" | "weekEnd"> | null; label?: ReactNode; actions?: ReactNode; hidden?: boolean; children: ReactNode }) {
  const { week, label, actions, hidden, children } = props;
  const { t, i18n } = useTranslation("home");
  const id = useId();
  // Both are days, with no time: read in UTC they stay the ones they are.
  const days = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <section className="panel week" data-hidden={hidden || undefined} aria-labelledby={id}>
      <div className="panel-header">
        <div className="week-title">
          <h2 id={id}>{t("weekly.heading")}</h2>
          {label}
        </div>
        {week && <span className="week-days">{days.formatRange(new Date(week.weekStart), new Date(week.weekEnd))}</span>}
        {actions}
      </div>
      {children}
    </section>
  );
}

/** Its ring and each track's count. `before`: how many were done when it was last seen, when some are drawn as won;
 * `bars`: each track's too, where there is room for them; `more`: what else its line has. */
export function WeekTracks({ met, tracks, bars, more, list }: {
  met: boolean;
  tracks: { name: string; done: number; target: number; color: string; before?: number }[];
  bars?: boolean;
  more?: (index: number) => ReactNode;
  list?: Ref<HTMLUListElement>;
}) {
  const { t } = useTranslation("home");
  return (
    <div className="week-tracks">
      <WeekRing met={met} tracks={tracks} />
      <ul ref={list} tabIndex={-1} aria-label={t("weekly.heading")} className="rise-list">
        {tracks.map(({ name, done, target, color, before = done }, index) => {
          const met = target > 0 && done >= target;
          return (
            <li key={index}>
              <span className="week-dot" style={{ background: color }} aria-hidden />
              <span className="week-name" title={name}>
                {name}
              </span>
              <span role="img" className="week-count mono" data-met={met || undefined} aria-label={t("weekly.barLabel", { name, done, target })}>
                {met && <Icon key={String(before < target)} svg={metIcon} small className={before < target ? "pop" : undefined} />}
                {done}/{target}
              </span>
              {bars && (
                <div className="week-bar" aria-hidden>
                  <Bar value={done / target} label="" color={color} />
                </div>
              )}
              {more?.(index)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
