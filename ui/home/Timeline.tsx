import { useTranslation } from "react-i18next";
import { Skeleton } from "../common/Skeleton";
import type { HistoryEntry } from "../api/outbox";
import { arrivedToday, deliveryMeta, deliveryTitle, hourMinute, isToday } from "../inbox/delivery";
import { useInbox } from "../inbox/store";
import { logoFor } from "../window/icons";
import { batchTitle, feed } from "../window/feed";
import { navigate } from "../window/navigate";
import { Disclosure } from "../common/Disclosure";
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
  /** A background batch's commands, shown when it is opened. */
  batch?: { key: string; at: number; title: string }[];
}

/** Today, newest first: what was saved from Nexus (the History) and what arrived in the Inbox (RF-09, RF-12). */
export function Timeline() {
  const { t, i18n } = useTranslation();
  const { entries } = useHistoryEntries();
  const { items } = useInbox();

  const text = (entry: HistoryEntry) => summary(entry, i18n.language, t) || actionName(entry, t);
  const saved: Moment[] = feed((entries ?? []).filter(({ savedAt }) => isToday(savedAt))).map((item) => {
    const entry = "batch" in item ? item.batch[0] : item.entry;
    return {
      key: `saved-${entry.command.id}-${entry.savedAt}`,
      at: entry.savedAt,
      module: entry.command.module,
      title: "batch" in item ? batchTitle(item.batch, t) : text(entry),
      meta: actionName(entry, t),
      status: t(`window.status.${entry.status}`),
      tone: statusTone[entry.status],
      batch:
        "batch" in item
          ? item.batch.map((one) => ({ key: one.command.id, at: one.savedAt, title: text(one) }))
          : undefined,
    };
  });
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
    <section className="panel" aria-labelledby="home-timeline">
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
              {moment.batch ? (
                <Disclosure summaryClassName="item-title" summary={moment.title}>
                  <ol className="timeline-batch">
                    {moment.batch.map((one) => (
                      <li key={one.key} className="item-meta">
                        {one.title}
                      </li>
                    ))}
                  </ol>
                </Disclosure>
              ) : (
                <div className="item-title">{moment.title}</div>
              )}
              <div className="item-meta">{moment.meta}</div>
            </div>
            <span className={`timeline-status timeline-${moment.tone}`}>{moment.status}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
