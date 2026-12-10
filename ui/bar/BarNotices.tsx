import { useTranslation } from "react-i18next";

// Why the card's app didn't take it (RF-39); the card stays open.
export type SendError = { code: "unavailable" } | { code: "failed"; detail: string };

// Nodex's check refused a password in a note's text (RNF-09).
const SECRET_REFUSED = "nodex.errors.secret";

/** RF-39: the card's app didn't take it; when it isn't answering, Retry sends the same command again. */
export function SendFailed({
  error,
  module,
  onRetry,
  onCancel,
}: {
  error: SendError;
  module: string;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const name = t(`${module}.name`, { defaultValue: module });
  return (
    <div className="bar-line bar-notice bar-send" role="alert">
      <span>
        {error.code === "unavailable"
          ? t("bar.send.unavailable", { module: name })
          : t("bar.send.failed", { module: name, detail: error.detail })}
      </span>
      {error.code === "unavailable" && (
        <>
          <button type="button" className="bar-button button-primary" onClick={onRetry}>
            {t("bar.send.retry")}
          </button>
          <button type="button" className="bar-button" onClick={onCancel}>
            {t("bar.send.cancel")}
          </button>
        </>
      )}
    </div>
  );
}

/** What went wrong reading or saving the phrase. */
export function Refused({ code, onSaveAsSecret }: { code: string; onSaveAsSecret: () => void }) {
  const { t } = useTranslation();
  return (
    <p className="bar-line bar-notice bar-send" role="alert">
      {/* A module's refusal comes with its own i18n key as the code (e.g. `nodex.errors.secret`). */}
      <span>{t([`bar.errors.${code}`, code, "bar.errors.failed"])}</span>
      {/* RNF-09: a password refused in a note's text goes to Nodex's save_secret instead. */}
      {code === SECRET_REFUSED && (
        <button type="button" className="bar-button button-primary" onClick={onSaveAsSecret}>
          {t("nodex.saveAsSecret")}
        </button>
      )}
    </p>
  );
}
