import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { retrySync, syncJobs, type SyncStatus } from "../api/sync";
import { List } from "./List";

const REFRESH_MS = 10_000;

/**
 * Background sync no one waits on (RF-39): TimeLog's upload, meeting notes and Gmail receipts. Each retries by
 * itself; "Retry now" wakes it.
 */
export function Sync() {
  const { t, i18n } = useTranslation();
  const [jobs, setJobs] = useState<SyncStatus[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () =>
    syncJobs().then(
      (jobs) => {
        setJobs(jobs);
        setFailed(false);
      },
      () => setFailed(true),
    );
  // The jobs send no events: while the view is on screen it reads them again every few seconds.
  useEffect(() => {
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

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
            {/* Paused by the test MCP, a retry would only wait again. */}
            {job.state !== "paused" && (
              <button
                type="button"
                className="row-button"
                // Each row has one: the label says which job.
                aria-label={t("window.sync.retryNowLabel", { job: t(`window.sync.jobs.${job.job}`) })}
                onClick={() => retrySync(job.job).then(load, load)}
              >
                {t("window.sync.retryNow")}
              </button>
            )}
          </span>
          {job.pending > 0 && <span className="row-detail row-full">{t("window.sync.pending", { count: job.pending })}</span>}
          {job.error && (
            <span className="row-detail row-full" title={job.error.detail}>
              {t([`window.sync.errors.${job.error.code}`, "window.sync.errors.unknown"])}
            </span>
          )}
          {job.lastAttemptMs !== null && (
            <span className="row-detail row-full">{t("window.sync.lastAttempt", { time: time.format(job.lastAttemptMs) })}</span>
          )}
          {job.nextRetryMs !== null && (
            <span className="row-detail row-full">{t("window.sync.nextRetry", { time: time.format(job.nextRetryMs) })}</span>
          )}
        </>
      )}
    />
  );
}
