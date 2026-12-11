import { useTranslation } from "react-i18next";
import { Skeleton } from "../common/Skeleton";
import { arrivedToday, deliveryMeta, deliveryTitle, hourMinute, isToday } from "../inbox/delivery";
import { useInbox } from "../inbox/store";
import { logoFor } from "../window/icons";
import { navigate } from "../window/navigate";
import { actionName, statusTone, summary } from "../window/summary";
import { useHistoryEntries } from "../window/useHistoryEntries";

interface Moment {
  key: string;
  at: number;
  module: string;
  title: string;
  meta: string;
  status: string;
  tone: "ok" | "wait" | "fail";
}

/** Today, newest first: what was saved from Nexus (the History) and what arrived in the Inbox (RF-09, RF-12). */
export function Timeline() {
  const { t, i18n } = useTranslation();
  const { entries } = useHistoryEntries();
  const { items } = useInbox();

  const saved: Moment[] = (entries ?? [])
    .filter(({ savedAt }) => isToday(savedAt))
    .map((entry) => ({
      key: `saved-${entry.command.id}-${entry.savedAt}`,
      at: entry.savedAt,
      module: entry.command.module,
      title: summary(entry, i18n.language, t) || actionName(entry, t),
      meta: actionName(entry, t),
      status: t(`window.status.${entry.status}`),
      tone: statusTone[entry.status],
    }));
  const arrived: Moment[] = (items ?? []).flatMap((item) => {
    const at = arrivedToday(item);
    if (!at) return [];
    const meta = deliveryMeta(item, t);
    return [
      {
        key: `inbox-${item.id}`,
        at: at.getTime(),
        module: "homefund",
        title: deliveryTitle(item),
        meta: [t("inbox.title"), meta].filter(Boolean).join(" · "),
        status: t("window.home.toReviewStatus"),
        tone: "wait" as const,
      },
    ];
  });
  const moments = [...saved, ...arrived].sort((a, b) => b.at - a.at);

  return (
    <section className="panel home-timeline" aria-labelledby="home-timeline">
      <div className="panel-header">
        <h2 id="home-timeline">{t("window.home.timeline")}</h2>
        <button type="button" className="link" onClick={() => navigate("history")}>
          {t("window.home.fullHistory")}
        </button>
      </div>
      {entries === null && <Skeleton />}
      {entries !== null && moments.length === 0
 && <p className="view-message">{t("window.home.timelineEmpty")}</p>}
      <ol className="timeline">
        {moments.map((moment) => (
          <li key={moment.key} className="timeline-row">
            <time className="item-time mono timeline-time" dateTime={new Date(moment.at).toISOString()}>
              {hourMinute(moment.at)}
            </time>
            <span className="timeline-rail">
              <img className="logo home-logo" src={logoFor(moment.module)} alt="" />
            </span>
            <div className="item-text timeline-text">
              <div className="item-title">{moment.title}</div>
              <div className="item-meta">{moment.meta}</div>
            </div>
            <span className={`timeline-status timeline-${moment.tone}`}>{moment.status}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
