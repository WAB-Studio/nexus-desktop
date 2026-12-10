import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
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
          <span className="row-detail">{summary(command.payload, labels ?? {}, i18n.language)}</span>
          <time className="row-detail" dateTime={new Date(savedAt).toISOString()}>
            {date.format(savedAt)}
          </time>
        </>
      )}
    />
  );
}

/** The payload's plain values as its card showed them (names, amounts with currency), in schema order, on one line. */
const summary = (payload: Record<string, unknown>, labels: Labels, locale: string) =>
  Object.entries(payload)
    .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value) && value !== "")
    .map(([key, value]) => {
      const label = labels[`/${key}`];
      // Amounts travel as cents; their label is the currency.
      if (typeof value === "number" && (key.endsWith("Cents") || /^[A-Z]{3}$/.test(label ?? ""))) {
        return formatMoney(value, label, locale);
      }
      return label ?? String(value);
    })
    .join(" · ");
