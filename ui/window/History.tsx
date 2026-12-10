import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { Labels } from "../api/interpret";
import { history, type HistoryEntry } from "../api/outbox";
import { formatMoney } from "../cards/money";
import { List } from "./List";

/** Everything saved from Nexus, with its status (RF-09). */
export function History() {
  const { t, i18n } = useTranslation();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    history().then(setEntries, () => setFailed(true));
  }, []);

  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  return (
    <List
      title={t("window.history")}
      empty={t("window.historyEmpty")}
      items={entries}
      failed={failed}
      render={({ command, status, savedAt, labels }) => (
        <>
          <span className="row-title">
            {t(`${command.module}.name`, { defaultValue: command.module })} ·{" "}
            {t(`${command.module}.actions.${command.action}`, { defaultValue: command.action })}
          </span>
          <span className={`row-status row-status-${status}`}>{t(`window.status.${status}`)}</span>
          <span className="row-detail">{summary(command.module, command.payload, labels ?? {}, i18n.language, t)}</span>
          <time className="row-detail" dateTime={new Date(savedAt).toISOString()}>
            {date.format(savedAt)}
          </time>
        </>
      )}
    />
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The payload's plain values as its card showed them, in schema order, on one line: names, amounts with currency,
 * days in the person's format, a yes/no flag by its field's name; an id with no name to show (an Inbox delivery's)
 * is left out.
 */
const summary = (module: string, payload: Record<string, unknown>, labels: Labels, locale: string, t: TFunction) =>
  Object.entries(payload)
    .map(([key, value]) => {
      const label = labels[`/${key}`];
      // Amounts travel as cents; their label is the currency.
      if (typeof value === "number" && (key.endsWith("Cents") || /^[A-Z]{3}$/.test(label ?? ""))) {
        return formatMoney(value, label, locale);
      }
      if (label) return label;
      if (value === true) return t(`${module}.fields.${key}`, { defaultValue: key });
      if (typeof value === "string" && DAY.test(value)) {
        const [year, month, day] = value.split("-").map(Number);
        return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(year, month - 1, day));
      }
      if (typeof value === "number" || (typeof value === "string" && !UUID.test(value))) return String(value);
      return "";
    })
    .filter(Boolean)
    .join(" · ");
