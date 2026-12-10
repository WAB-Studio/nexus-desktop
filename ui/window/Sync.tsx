import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { retrySync, syncJobs, type SyncStatus } from "../api/sync";
import { List } from "./List";

/**
 * Background sync no one waits on (RF-39): TimeLog's upload, meeting notes and Gmail receipts. Each retries by
 * itself; "Retry now" wakes it.
 */
export function Sync() {
  const { t, i18n } = useTranslation();
  const [jobs, setJobs] = useState<SyncStatus[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => syncJobs().then(setJobs, () => setFailed(true));
  useEffect(() => {
    load();
  }, []);

  // The core's error reads "unavailable: <detail>" or "sign in again: <detail>": the kind is said in words, the
  // detail (internal, in English) left out; any other text is an app's own reason and shows as it is.
  const syncError = (error: string) =>
    error.startsWith("unavailable:")
      ? t("window.sync.errors.unavailable")
      : error.startsWith("sign in again:")
        ? t("window.sync.errors.signIn")
        : error;
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" });
  return (
    <List
      title={t("window.sync.title")}
      empty={t("window.sync.empty")}
      items={jobs}
      failed={failed}
      keyOf={(job) => job.job}
      render={(job) => (
        <>
          <span className="row-title">{t(`window.sync.jobs.${job.job}`)}</span>
          <span className="row-actions">
            <span className={`row-status row-status-${job.state}`}>{t(`window.sync.state.${job.state}`)}</span>
            <button type="button" className="row-button" onClick={() => retrySync(job.job).then(load, load)}>
              {t("window.sync.retryNow")}
            </button>
          </span>
          {job.pending > 0 && <span className="row-detail">{t("window.sync.pending", { count: job.pending })}</span>}
          {job.error && <span className="row-detail">{syncError(job.error)}</span>}
          {job.lastAttemptMs !== null && (
            <span className="row-detail">{t("window.sync.lastAttempt", { time: time.format(job.lastAttemptMs) })}</span>
          )}
          {job.nextRetryMs !== null && (
            <span className="row-detail">{t("window.sync.nextRetry", { time: time.format(job.nextRetryMs) })}</span>
          )}
        </>
      )}
    />
  );
}
