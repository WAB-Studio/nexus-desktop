import retryIcon from "@fluentui/svg-icons/icons/arrow_clockwise_16_regular.svg?raw";
import waitingIcon from "@fluentui/svg-icons/icons/clock_20_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw";
import failedIcon from "@fluentui/svg-icons/icons/error_circle_20_regular.svg?raw";
import { useRef, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { GenerationJob } from "studyaid-client/api";
import { Button, Spinner } from "../../common/Button";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { useKept } from "../../common/kept";
import { useCurriculum, useTrackColor } from "../curriculum/useCurriculum";
import { jobTrack, queueFull } from "../lib/generation";
import { elapsed } from "../lib/time";
import { useNow } from "../lib/useNow";
import { GenerateError } from "./GenerateError";
import "./generation.css";
import { underWay, useGenerate, useGeneration, useWritingHere } from "./useGeneration";

const SHOWN_STEPS = 6;

/** The exercises being written, or the last one if it failed, until it is dismissed: one that is ready shows by itself.
 * `children`, when there is none of them. */
export function GenerationCard({ children }: { children?: ReactNode }) {
  const { t } = useTranslation("home");
  const { data } = useGeneration();
  const here = useWritingHere();
  const nameOf = useTrackNames();
  // With when it was asked: the server may count its jobs from 1 again.
  const idOf = ({ id, queuedAt }: GenerationJob) => `${id} ${queuedAt}`;
  const [dismissed, setDismissed] = useKept<string>("studyaid.generation.dismissed");
  const root = useRef<HTMLDivElement>(null);
  const active = underWay(data);
  const last = data?.recent[0];
  const failed = active.length === 0 && last?.status === "failed" && idOf(last) !== dismissed ? last : undefined;
  const next = data?.queued.filter((job) => !active.includes(job)) ?? [];
  // What was pressed goes with its card: the focus stays where it was.
  const stay = () => root.current?.focus();
  return (
    <>
      <div ref={root} tabIndex={-1} className="generation" aria-live="polite">
        {active.map((job) => (
          <ActiveJob key={idOf(job)} job={job} here={here} />
        ))}
        {failed && (
          <FailedJob
            key={idOf(failed)}
            job={failed}
            full={queueFull(data)}
            onRetried={stay}
            onDismiss={() => {
              stay();
              setDismissed(idOf(failed));
            }}
          />
        )}
        {next.length > 0 && (
          <p className="generation-note rise">{t("generation.nextInQueue", { list: next.map((job) => nameOf(jobTrack(job))).join(", ") })}</p>
        )}
      </div>
      {active.length === 0 && !failed && children}
    </>
  );
}

function useTrackNames() {
  const { data } = useCurriculum();
  return (track: string) => data?.tracks.find(({ id }) => id === track)?.name ?? track;
}

const colored = (color: string) => ({ "--job-color": color }) as CSSProperties;

/** One that waits, is written here, or was being written by a Nexus that is not this one. */
function ActiveJob({ job, here }: { job: GenerationJob; here: boolean }) {
  const { t } = useTranslation("home");
  const track = jobTrack(job);
  const name = useTrackNames()(track);
  const color = useTrackColor(track);
  const queued = job.status === "queued";
  const writing = !queued && here;
  const now = useNow(writing);
  const since = job.startedAt ?? job.queuedAt;
  const steps = job.steps.slice(-SHOWN_STEPS).reverse();
  return (
    <section className="generation-job rise" style={colored(color)} aria-label={name}>
      <header className="generation-head">
        {writing ? <Spinner /> : <Icon svg={waitingIcon} />}
        <span className="generation-title">{writing ? t("generation.generating", { track: name }) : name}</span>
        <span>{t(writing || queued ? `generation.status.${job.status}` : "generation.elsewhere")}</span>
        {job.attempt > 1 && <span className="generation-note">{t("generation.attempt", { attempt: job.attempt, max: job.maxAttempts })}</span>}
        {writing && (
          <span role="timer" className="generation-time mono">
            {elapsed(since, now)}
          </span>
        )}
      </header>
      {steps.length > 0 && (
        <Disclosure className="generation-steps" summary={<span className="generation-step">{steps[0].text}</span>}>
          <ol>
            {steps.map(({ ts, text }, index) => (
              <li key={job.steps.length - index}>
                <span className="mono">+{elapsed(since, Date.parse(ts))}</span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </Disclosure>
      )}
    </section>
  );
}

function FailedJob(props: { job: GenerationJob; full: boolean; onRetried: () => void; onDismiss: () => void }) {
  const { job, full, onRetried, onDismiss } = props;
  const { t } = useTranslation("home");
  const track = jobTrack(job);
  const name = useTrackNames()(track);
  const generate = useGenerate();
  const [reason, ...rest] = (job.error ?? "").trim().split("\n");
  return (
    <section className="generation-job rise" data-failed style={colored("var(--color-danger)")} aria-label={name}>
      <header className="generation-head">
        <Icon svg={failedIcon} />
        <span className="generation-title">{t("generation.failed", { track: name })}</span>
        <Button className="button button-small button-ghost button-icon" aria-label={t("generation.dismiss")} title={t("generation.dismiss")} onClick={onDismiss}>
          <Icon svg={dismissIcon} />
        </Button>
      </header>
      {rest.length > 0 ? (
        <Disclosure className="generation-steps" summary={<span className="generation-step">{reason}</span>}>
          <p className="generation-reason">{rest.join("\n").trim()}</p>
        </Disclosure>
      ) : (
        reason && <p className="generation-note">{reason}</p>
      )}
      <GenerateError error={generate.error} />
      <Button
        className="button button-small"
        pending={generate.isPending}
        disabled={full}
        onClick={() => generate.mutate(track, { onSuccess: onRetried })}
      >
        <Icon svg={retryIcon} small />
        {t("generation.retry")}
      </Button>
    </section>
  );
}
