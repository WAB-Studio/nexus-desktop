import doneIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Spinner } from "../../common/Button";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { duration, stepText, type Step } from "../lib/agentSteps";
import { useNow } from "../lib/useNow";
import "./chat.css";

/**
 * What an agent does during a turn, step by step: the ones done with how long they took, and the current one with its
 * timer. Once the reply starts they fold into one line.
 */
export function Steps(props: {
  steps: Step[];
  /** When the turn was sent: the total time counts from here. */
  startedAt: number;
  /** The reply's text has begun: fold the steps. */
  replying: boolean;
  /** What to show before the first step. */
  waiting?: string;
}) {
  const { steps, startedAt, replying, waiting } = props;
  const { t } = useTranslation("settings");
  const now = useNow(!replying);
  if (replying) {
    if (steps.length === 0) return null;
    const total = duration((steps.at(-1)!.endedAt ?? now) - startedAt);
    return (
      <Disclosure
        className="study-steps-folded"
        summary={[t("activity.steps", { count: steps.length }), total].filter(Boolean).join(" · ")}
      >
        <StepList steps={steps} now={now} />
      </Disclosure>
    );
  }
  if (steps.length === 0)
    return (
      <p className="study-step">
        <Spinner />
        <span className="study-step-text">{waiting ?? t("activity.thinking")}</span>
        <span className="study-step-time">{duration(now - startedAt)}</span>
      </p>
    );
  return <StepList steps={steps} now={now} />;
}

function StepList({ steps, now }: { steps: Step[]; now: number }) {
  const { t } = useTranslation("settings");
  return (
    <ol className="study-steps">
      {steps.map((step) => {
        const current = step.endedAt === undefined;
        return (
          <li key={step.id} className="study-step rise" aria-current={current ? "step" : undefined}>
            {current ? <Spinner /> : <Icon svg={doneIcon} small className="study-step-done" />}
            <span className="study-step-text">{stepText(t, step)}</span>
            <span className="study-step-time">{duration((step.endedAt ?? now) - step.startedAt)}</span>
          </li>
        );
      })}
    </ol>
  );
}
