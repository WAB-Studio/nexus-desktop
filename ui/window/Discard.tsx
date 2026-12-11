import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../common/Button";

type Props = {
  label: string;
  ask: string;
  /** A promise keeps the confirming button busy until it ends. */
  onYes: () => unknown;
  /** The confirming button; "Yes, discard" by default. */
  yes?: string;
};

/** A Discard button that asks first; the question takes the keyboard and Esc takes it back. */
export function Discard({ label, ask, onYes, yes }: Props) {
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
      <ActionButton className="row-button row-danger" autoFocus action={async () => onYes()}>
        {yes ?? t("window.discardYes")}
      </ActionButton>

      <button type="button" className="row-button" onClick={() => setAsking(false)}>
        {t("window.cancel")}
      </button>
    </span>
  );
}
