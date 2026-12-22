import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";

/** Why what was just done did not go, beside it, with `onRetry` when it can be sent again as it was. What could not be
 * read is `LoadError`'s. */
export function ActionError({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  const { t } = useTranslation("common");
  return (
    <div role="alert" className="action-error rise">
      {children}
      {onRetry && (
        <Button className="button button-small" onClick={onRetry}>
          {t("tryAgain")}
        </Button>
      )}
    </div>
  );
}
