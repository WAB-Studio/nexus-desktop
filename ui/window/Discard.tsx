import { useState } from "react";
import { useTranslation } from "react-i18next";

/** A Discard button that asks first; the question takes the keyboard and Esc takes it back. */
export function Discard({ label, ask, onYes }: { label: string; ask: string; onYes: () => void }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);

  if (!asking)
    return (
      <button type="button" className="row-button" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <span
      className="row-actions"
      role="group"
      aria-label={ask}
      onKeyDown={(event) => {
        if (event.key === "Escape") setAsking(false);
      }}
    >
      <span>{ask}</span>
      <button type="button" className="row-button row-danger" autoFocus onClick={onYes}>
        {t("window.discardYes")}
      </button>
      <button type="button" className="row-button" onClick={() => setAsking(false)}>
        {t("window.cancel")}
      </button>
    </span>
  );
}
