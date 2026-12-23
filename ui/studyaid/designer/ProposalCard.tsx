import applyIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import warningIcon from "@fluentui/svg-icons/icons/warning_16_regular.svg?raw";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import "./designer.css";

/** What the student answers a proposal with. */
export interface Answer {
  /** Not now: the designer is still working, or an answer is on its way. */
  disabled: boolean;
  onApply: () => void;
  onDismiss: () => void;
}

/** Something the designer proposes: nothing changes until the student applies it. */
export function ProposalCard(props: {
  heading: string;
  summary: string;
  /** What it was made from changed since: it can only be dismissed. */
  stale?: string | false;
  apply: string;
  answer: Answer;
  children: ReactNode;
}) {
  const { heading, summary, stale, answer } = props;
  const { t } = useTranslation("settings");
  return (
    <section className="proposal rise" aria-label={heading}>
      <div>
        <p className="proposal-heading">{heading}</p>
        <p className="proposal-summary">{summary}</p>
      </div>
      {stale && <Warning>{stale}</Warning>}
      {props.children}
      <div className="proposal-actions">
        <Button className="button button-small button-primary" disabled={answer.disabled || !!stale} onClick={answer.onApply}>
          <Icon svg={applyIcon} small />
          {props.apply}
        </Button>
        <Button className="button button-small" disabled={answer.disabled} onClick={answer.onDismiss}>
          <Icon svg={dismissIcon} small />
          {t("proposal.dismiss")}
        </Button>
      </div>
    </section>
  );
}

export const Warning = ({ children }: { children: ReactNode }) => (
  <p className="proposal-warning">
    <Icon svg={warningIcon} small />
    <span>{children}</span>
  </p>
);

/** What the designer does next, as part of a sentence. */
export const announced = (next: string) => next.replace(/\.+$/, "");
