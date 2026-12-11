import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import search from "@fluentui/svg-icons/icons/search_20_regular.svg?raw";
import type { CommandStatus, HistoryEntry } from "../api/outbox";
import { hourMinute } from "../inbox/delivery";
import { logoFor } from "./icons";
import { batchTitle, feed, type FeedItem } from "./feed";
import { actionName, statusTone, summary } from "./summary";
import { useHistoryEntries } from "./useHistoryEntries";
import { Skeleton } from "../common/Skeleton";
import "./history.css";

const STATUSES: CommandStatus[] = ["sent", "pending", "failed"];

/** Everything saved from Nexus, by day, with its status (RF-09); searched and filtered on screen. */
export function History() {
  const { t, i18n } = useTranslation();
  const { entries, failed } = useHistoryEntries();
  const [query, setQuery] = useState("");
  const [module, setModule] = useState("");
  const [status, setStatus] = useState("");

  const text = (entry: HistoryEntry) => summary(entry, i18n.language, t) || actionName(entry, t);
  const modules = [...new Set((entries ?? []).map(({ command }) => command.module))];
  const needle = query.trim().toLocaleLowerCase();
  const shown = (entries ?? []).filter(
    (entry) =>
      (!module || entry.command.module === module) &&
      (!status || entry.status === status) &&
      (!needle || `${text(entry)} ${actionName(entry, t)}`.toLocaleLowerCase().includes(needle)),
  );
  // Newest first already: each day is a run of rows, its background sends folded in batches.
  const days: { label: string; entries: HistoryEntry[] }[] = [];
  for (const entry of shown) {
    const label = dayLabel(entry.savedAt, i18n.language, t);
    if (days.at(-1)?.label !== label) days.push({ label, entries: [] });
    days.at(-1)!.entries.push(entry);
  }

  const message = failed
    ? t("window.loadFailed")
    : entries?.length === 0
      ? t("window.historyEmpty")
      : entries && shown.length === 0
        ? t("window.historyNoMatch")
        : null;

  return (
    <section className="view" aria-labelledby="history-title">
      <header className="view-header">
        <div>
          <h1 id="history-title">{t("window.history")}</h1>
          <p className="view-lead">{t("window.historyLead")}</p>
        </div>
      </header>
      {entries && entries.length > 0 && (
        <div className="history-filters">
          <label className="history-search">
            <span className="history-search-icon" aria-hidden dangerouslySetInnerHTML={{ __html: search }} />
            <input
              type="search"
              aria-label={t("window.historySearch")}
              placeholder={t("window.historySearch")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <select
            className="history-select"
            aria-label={t("window.historyApps")}
            value={module}
            onChange={(event) => setModule(event.target.value)}
          >
            <option value="">{t("window.historyAllApps")}</option>
            {modules.map((id) => (
              <option key={id} value={id}>
                {t(`${id}.name`, { defaultValue: id })}
              </option>
            ))}
          </select>
          <select
            className="history-select"
            aria-label={t("window.historyStatuses")}
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">{t("window.historyAllStatuses")}</option>
            {STATUSES.map((id) => (
              <option key={id} value={id}>
                {t(`window.status.${id}`)}
              </option>
            ))}
          </select>
        </div>
      )}
      {!entries && !failed && <Skeleton count={5} />}
      {message && (

        <p className="view-message" role={failed ? "alert" : undefined}>
          {message}
        </p>
      )}
      {days.map((day) => (
        <section key={day.label} className="history-day" aria-label={day.label}>
          <h2 className="history-day-title mono">{day.label}</h2>
          <ol className="panel history-rows">
            {feed(day.entries).map((item) => (
              <Row key={key(item)} item={item} text={text} />
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}

const key = (item: FeedItem) => {
  const entry = "batch" in item ? item.batch[0] : item.entry;
  return `${entry.command.id}-${entry.savedAt}`;
};

function Row({ item, text }: { item: FeedItem; text: (entry: HistoryEntry) => string }) {
  const { t } = useTranslation();
  const entry = "batch" in item ? item.batch[0] : item.entry;
  return (
    <li className="item history-row">
      <time className="item-time mono" dateTime={new Date(entry.savedAt).toISOString()}>
        {hourMinute(entry.savedAt)}
      </time>
      <img className="logo history-logo" src={logoFor(entry.command.module)} alt="" />
      <div className="item-text">
        {"batch" in item ? (
          <details>
            <summary className="item-title">{batchTitle(item.batch, t)}</summary>
            <ol className="history-batch">
              {item.batch.map((one) => (
                <li key={one.command.id} className="item-meta">
                  {text(one)}
                </li>
              ))}
            </ol>
          </details>
        ) : (
          <div className="item-title">{text(entry)}</div>
        )}
        <div className="item-meta">{actionName(entry, t)}</div>
        {entry.warnings.length > 0 && (
          <div className="item-meta row-warning">{t("window.warnings", { warnings: entry.warnings.join(" ") })}</div>
        )}
      </div>
      <span className={`chip chip-${statusTone[entry.status]}`}>{t(`window.status.${entry.status}`)}</span>
    </li>
  );
}

/** "TODAY · WEDNESDAY 10", "YESTERDAY · TUESDAY 9", else the weekday and the date. */
function dayLabel(ms: number, locale: string, t: TFunction) {
  const day = new Date(ms);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric" }).format(day);
  if (day.toDateString() === today.toDateString()) return t("window.historyToday", { date });
  if (day.toDateString() === yesterday.toDateString()) return t("window.historyYesterday", { date });
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(day);
}
