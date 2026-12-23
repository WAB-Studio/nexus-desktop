import retryIcon from "@fluentui/svg-icons/icons/arrow_clockwise_16_regular.svg?raw";
import warningIcon from "@fluentui/svg-icons/icons/warning_20_regular.svg?raw";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./Button";
import { Icon } from "./Icon";
import "./LoadError.css";

/** In the place of what could not be read: why, and trying again. What a person did that failed is said elsewhere (a
 * toast, or a line beside its button). */
export function LoadError(props: {
  message: string;
  /** Reads it again; the button is busy until the promise ends. */
  onRetry?: () => Promise<unknown>;
  /** Another way on, beside the button. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { onRetry, children } = props;
  return (
    <div role="alert" className="load-error">
      <p className="load-error-text">
        <Icon svg={warningIcon} />
        {props.message}
      </p>
      {(onRetry || children) && (
        <div className="load-error-actions">
          {onRetry && (
            <ActionButton className="button button-small" action={onRetry}>
              <Icon svg={retryIcon} small />
              {t("common.retry")}
            </ActionButton>
          )}
          {children}
        </div>
      )}
    </div>
  );
}
