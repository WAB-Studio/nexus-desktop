import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CardProblems } from "../api/interpret";
import type { Edit } from "./edit";
import { formatMoney, parseMoney } from "./money";

interface Props {
  id: string;
  path: string;
  /** `null`: a required amount the phrase didn't give, empty until the person types it. */
  cents: number | null;
  currency: string | undefined;
  /** The core's reason the amount can't be saved (out of range). */
  problem: CardProblems["amounts"][string] | null;
  /** The amount is in another currency than the app would record it in (R4-14). */
  mismatch: CardProblems["currency"];
  onEdit: Edit;
  onSave: () => void;
}

// Text that isn't a number leaves no amount in the payload (never the one before the edit) and the field says so.
// The core says when an amount, typed or from the phrase, is out of range or in another currency than the
// account's; either blocks Save, and typing the amount again takes it in the currency it will be recorded in.
export function MoneyField({ id, path, cents, currency, problem: outOfRange, mismatch, onEdit, onSave }: Props) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [text, setText] = useState(cents === null ? "" : formatMoney(cents, currency, locale));
  const [shown, setShown] = useState(cents);
  const [unreadable, setUnreadable] = useState(false);
  // A change from outside the field (the products' sum taken as the total) shows in it.
  if (cents !== shown) {
    setShown(cents);
    if (cents !== null) setText(formatMoney(cents, currency, locale));
    setUnreadable(false);
  }
  const problem = unreadable ? ({ kind: "amount" } as const) : outOfRange;
  const errorId = `${id}-error`;
  const wrong = problem !== null || mismatch !== null;
  return (
    <>
      <input
        id={id}
        name={path}
        className="card-input card-money"
        value={text}
        aria-invalid={wrong}
        aria-describedby={wrong ? errorId : undefined}
        onChange={(event) => {
          setText(event.target.value);
          const parsed = parseMoney(event.target.value);
          setUnreadable(parsed === null);
          setShown(parsed);
          onEdit(path, parsed, mismatch?.sent);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (!wrong) onSave();
        }}
      />
      {problem ? (
        <span id={errorId} className="card-error" role="alert">
          {problem.kind === "amountTooLarge"
            ? t("bar.errors.amountTooLarge", { max: formatMoney(problem.max, currency, locale) })
            : t("bar.errors.amount")}
        </span>
      ) : (
        mismatch && (
          <span id={errorId} className="card-error" role="alert">
            {t("bar.errors.currency", { ...mismatch })}
          </span>
        )
      )}
    </>
  );
}
