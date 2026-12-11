import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Card } from "../api/interpret";
import { Button } from "../common/Button";
import { logoFor } from "../window/icons";
import type { Edit } from "./edit";
import { Field } from "./Field";
import { formatMoney } from "./money";
import { useCardProblems } from "./problems";
import "./cards.css";

interface Props {
  card: Card;
  onEdit: Edit;
  onSave: () => void;
  /** R4-08: a list that failed loads on Retry: the bar reads the card again with the app's lists. */
  onRecovered?: () => void;
  /** The bar's own Cancel and Save buttons under the card; the Inbox's editor has its own. */
  onCancel?: () => void;
  /** RF-39: the app didn't answer, so it may have applied the command: only Retry or Cancel, never a change. */
  locked?: boolean;
  /** Save pressed and on its way: its button spins and takes no second press. */
  saving?: boolean;
}

// The confirmation card of every app (RF-03): its name and action, one row per field, then what blocks Save and the
// buttons. Each module names its texts in `<module>.json`: `name`, `actions.<action>`, `fields.<field>`.
export function CardView({ card, onEdit, onSave, onRecovered, onCancel, locked = false, saving = false }: Props) {
  const { t, i18n } = useTranslation();
  const { module, action } = card.command;
  const problems = useCardProblems(card);
  const gap = problems?.splitsGap ?? null;
  // RF-10: the footer says it when the products don't add up; Claude's own wording of the same gap would repeat it.
  const shown = gap ? withoutTotalNotes(card) : card;
  const missing = (problems?.missing ?? []).map((name) => t(`${module}.fields.${name}`, { defaultValue: name }));
  const logo = logoFor(module);
  const money = (cents: number) => formatMoney(cents, card.labels["/amountCents"], i18n.language);
  const root = useRef<HTMLElement>(null);
  // RF-10: the products' sum becomes the total; the keyboard goes on to the amount, where Enter saves.
  const takeSum = (sum: number) => {
    onEdit("/amountCents", sum);
    root.current?.querySelector<HTMLInputElement>('input[name="/amountCents"]')?.focus();
  };
  const footer = missing.length > 0 || gap || (onCancel && !locked);
  return (
    <section ref={root} className="card" aria-label={t(`${module}.name`, { defaultValue: module })}>
      <h2 className="card-title">
        {logo && <img className="card-logo" src={logo} alt="" />}
        {t(`${module}.name`, { defaultValue: module })} · {t(`${module}.actions.${action}`, { defaultValue: action })}
      </h2>
      <fieldset className="card-fields" disabled={locked}>
        {card.fields.map(({ name, value }) => (
          <Field key={name} card={shown} problems={problems} path={`/${name}`} name={name} value={value} onEdit={onEdit} onSave={onSave} onRecovered={onRecovered} />
        ))}
      </fieldset>
      {/* Stays in view while a long card scrolls. */}
      {footer && (
        <div className="card-footer">
          {missing.length > 0 && (
            <p className="card-error" role="alert">
              {t("bar.missing", { fields: missing.join(", ") })}
            </p>
          )}
          {gap && (
            <p className="card-error card-retry" role="alert">
              <span>
                {gap.total === null
                  ? t("bar.splitsSum", { sum: money(gap.sum) })
                  : t("bar.splitsGap", { sum: money(gap.sum), total: money(gap.total) })}
              </span>
              <button type="button" className="card-button" onClick={() => takeSum(gap.sum)}>
                {t("bar.useSum", { sum: money(gap.sum) })}
              </button>
            </p>
          )}
          {onCancel && !locked && (
            <div className="card-actions">
              <button type="button" className="card-button" onClick={onCancel}>
                {t("bar.send.cancel")}
              </button>
              <Button className="card-button button-primary" pending={saving} onClick={onSave}>
                {t("bar.save")}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function withoutTotalNotes(card: Card): Card {
  if (!card.notes) return card;
  const notes = Object.fromEntries(Object.entries(card.notes).filter(([path]) => path !== "/amountCents"));
  return { ...card, notes };
}
