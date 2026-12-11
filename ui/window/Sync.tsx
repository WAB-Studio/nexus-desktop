import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import arrow from "@fluentui/svg-icons/icons/arrow_right_20_regular.svg?raw";
import info from "@fluentui/svg-icons/icons/info_20_regular.svg?raw";
import { Button } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { useKept } from "../common/kept";
import { useAction } from "../common/useAction";
import { retrySync, syncJobs, type SyncJob, type SyncStatus } from "../api/sync";
// One date format across the window, the UI language's (R3-14, R4-17).
import { stamp } from "../meetings/live";
import { accountState, ago, useGmailAccounts } from "../settings/GmailAccounts";
import { brandLogo, logoFor } from "./icons";
import { Disclosure } from "../common/Disclosure";
import "./sync.css";

const REFRESH_MS = 10_000;

// Where each job takes things from and to, as two logos.
const ENDS: Record<SyncJob, [string | undefined, string | undefined]> = {
  gmail: [brandLogo, logoFor("homefund")],
  meetings: [logoFor("meetings"), logoFor("nodex")],
  timelog: [logoFor("timelog"), logoFor("timelog")],
};

/** How a job reads, here and on Home, so both always say the same. */
export const TONES: Record<SyncStatus["state"], "ok" | "wait" | "fail"> = {
  ok: "ok",
  waiting: "wait",
  paused: "wait",
  failing: "fail",
};

const OUTCOME_MS = 6_000;

/**
 * Background sync no one waits on (RF-39): TimeLog's upload, meeting notes and Gmail receipts. Each retries by
 * itself; "Run now" wakes it.
 */
/** The jobs, read again every few seconds while the window is visible: they send no events. */
export function useSyncJobs(): [SyncStatus[] | null, boolean, () => Promise<void>] {
  const [jobs, setJobs] = useKept<SyncStatus[]>("sync");
  const [failed, setFailed] = useState(false);
  const load = () =>
    syncJobs().then(
      (jobs) => {
        setJobs(jobs ?? []);
        setFailed(false);
      },
      () => setFailed(true),
    );
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
  return [jobs, failed, load];
}

export function Sync() {
  const { t } = useTranslation();
  const [jobs, failed, load] = useSyncJobs();
  const count = (tone: string) => (jobs ?? []).filter((job) => TONES[job.state] === tone).length;

  return (
    <section className="view" aria-labelledby="sync-title">
      <header>
        <h1 id="sync-title">{t("window.sync.title")}</h1>
      </header>
      {failed && (
        <p className="view-message" role="alert">
          {t("window.loadFailed")}
        </p>
      )}
      {!jobs && !failed && <Skeleton />}
      {jobs?.length === 0 && <p className="view-message">{t("window.sync.empty")}</p>}
      {jobs && jobs.length > 0 && (
        <>
          <dl className="sync-stats">
            {(["ok", "wait", "fail"] as const).map((tone) => (
              <div key={tone} className="sync-stat">
                <dt>{t(`window.sync.count.${tone}`)}</dt>
                <dd className={`mono sync-stat-${tone}`}>{count(tone)}</dd>
              </div>
            ))}
          </dl>
          <ul className="sync-jobs">
            {jobs.map((job) => (
              <Job
                key={job.job}
                job={job}
                // The row reads again before the button comes back, so "Last try" already says now.
                onRun={() => retrySync(job.job).finally(load)}
              />
            ))}
          </ul>
        </>
      )}
      <p className="sync-note">
        <span className="sync-note-icon" aria-hidden dangerouslySetInnerHTML={{ __html: info }} />
        {t("window.sync.note")}
      </p>
    </section>
  );
}

function Job({ job, onRun }: { job: SyncStatus; onRun: () => Promise<SyncStatus | null> }) {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState<string | null>(null);
  useEffect(() => {
    if (!outcome) return;
    const timer = window.setTimeout(() => setOutcome(null), OUTCOME_MS);
    return () => window.clearTimeout(timer);
  }, [outcome]);
  const action = useAction(async () => {
    setOutcome(null);
    try {
      const after = await onRun();
      setOutcome(t(`window.sync.outcome.${outcomeKey(after)}`, { count: after?.lastItems ?? 0 }));
    } catch {
      setOutcome(t("window.sync.outcome.failed"));
    }
  });
  const running = action.pending;
  const verb = running ? "running" : job.state === "failing" ? "retryNow" : "runNow";
  const name = t(`window.sync.jobs.${job.job}`);
  const [from, to] = ENDS[job.job] ?? [];
  const details = [
    job.pending > 0 && t("window.sync.pending", { count: job.pending }),
    job.error &&
      t([
        `window.sync.errors.${job.error.code}_${job.job}`,
        `window.sync.errors.${job.error.code}`,
        "window.sync.errors.unknown",
      ]),
    job.lastAttemptMs !== null && t("window.sync.lastAttempt", { time: stamp(job.lastAttemptMs) }),
    job.nextRetryMs !== null && t("window.sync.nextRetry", { time: stamp(job.nextRetryMs) }),
  ].filter(Boolean);
  return (
    <li className="panel sync-job">
      <span className="sync-ends" aria-hidden>
        <img className="logo sync-logo" src={from} alt="" />
        <span className="sync-arrow" dangerouslySetInnerHTML={{ __html: arrow }} />
        <img className="logo sync-logo" src={to} alt="" />
      </span>
      <div className="item-text sync-text">
        <div className="sync-name">{name}</div>
        {details.length > 0 && (
          <div className="item-meta" title={job.error?.detail}>
            {details.join(" · ")}
          </div>
        )}
      </div>
      {/* A test run's own meetings still go to the fake Nodex while sync is paused: the meetings row says so. */}
      {outcome && (
        <span className="sync-outcome" role="status">
          {outcome}
        </span>
      )}
      <span className={`chip chip-${running ? "wait" : TONES[job.state]}`}>
        {running
          ? t("window.sync.state.running")
          : t([`window.sync.state.${job.state}_${job.job}`, `window.sync.state.${job.state}`])}
      </span>
      {/* Paused by the test MCP, a retry would only wait again. */}
      {job.state !== "paused" && (
        <Button
          className="button"
          // Each job has one: the label says which.
          aria-label={t(`window.sync.${verb}Label`, { job: name })}
          pending={running}
          onClick={() => void action.run()}
        >
          {t(`window.sync.${verb}`)}
        </Button>
      )}
      {job.job === "gmail" && <GmailAccounts />}
    </li>
  );
}

/** What a finished "Run now" says: `null` is a try still going when the core stopped waiting. */
function outcomeKey(after: SyncStatus | null): string {
  if (!after) return "slow";
  if (after.error) return "failed";
  if (after.lastItems === null) return "done";
  return after.lastItems === 0 ? "nothingNew" : "sent";
}

/** The Gmail row's accounts: how many and how many to reconnect, and each one's state when opened. */
function GmailAccounts() {
  const { t } = useTranslation();
  const [accounts] = useGmailAccounts();
  if (accounts.length === 0) return null;
  const reconnect = accounts.filter((account) => accountState(account)[1] === "reconnect").length;
  return (
    <Disclosure
      className="sync-accounts"
      summaryClassName="item-meta"
      summary={[
        t("window.sync.gmailAccounts", { count: accounts.length }),
        reconnect > 0 && t("window.sync.gmailReconnect", { count: reconnect }),
      ]
        .filter(Boolean)
        .join(" · ")}
    >
      <ul className="sync-account-list">
        {accounts.map((account) => {
          const [tone, state] = accountState(account);
          return (
            <li key={account.address} className="sync-account">
              <span className="item-text">{account.address}</span>
              <span className="item-meta">
                {account.readMs === null ? t("gmail.notRead") : t("gmail.read", { ago: ago(account.readMs) })}
              </span>
              <span className={`chip chip-${tone}`}>{t(`gmail.state.${state}`)}</span>
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}
