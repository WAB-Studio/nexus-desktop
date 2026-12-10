import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Card } from "../api/interpret";
import { Field, type Edit } from "./Field";
import { formatMoney } from "./money";
import { stillMissing } from "./missing";
import { splitsGap } from "./splits";
import { useBudgetWarning } from "./useBudgetWarning";
import { logoFor } from "../window/icons";
import "./cards.css";

interface Props {
  card: Card;
  onEdit: Edit;
  onSave: () => void;
  /** R4-08: a list that failed loads on Retry: the bar reads the card again with the app's lists. */
  onRecovered?: () => void;
  /** The bar's own Cancel and Save buttons under the card; the Inbox's editor has its own. */
  onCancel?: () => void;
}

// Each module names its texts in `<module>.json`: `name`, `actions.<action>`, `fields.<field>`.
export function CardView({ card, onEdit, onSave, onRecovered, onCancel }: Props) {
  const { t, i18n } = useTranslation();
  const { module, action } = card.command;
  const gap = splitsGap(card);
  // RF-10: the footer says it when the products don't add up; Claude's own wording of the same gap would repeat it.
  const shown = gap ? withoutTotalNotes(card) : card;
  const missing = stillMissing(card).map((name) => t(`${module}.fields.${name}`, { defaultValue: name }));
  const logo = logoFor(module);
  const money = (cents: number) => formatMoney(cents, card.labels["/amountCents"], i18n.language);
  const root = useRef<HTMLElement>(null);
  const budget = useBudgetWarning(card);
  // RF-10: the products' sum becomes the total; the keyboard goes on to the amount, where Enter saves.
  const takeSum = (sum: number) => {
    onEdit("/amountCents", sum);
    root.current?.querySelector<HTMLInputElement>('input[name="/amountCents"]')?.focus();
  };
  return (
    <section ref={root} className="card" aria-label={t(`${module}.name`, { defaultValue: module })}>
      <h2 className="card-title">
        {logo && <img className="logo" src={logo} alt="" />}
        <span>
          {t(`${module}.name`, { defaultValue: module })} ·{" "}
          {t(`${module}.actions.${action}`, { defaultValue: action })}
        </span>
        <span className="card-review">{t("bar.review")}</span>
      </h2>
      <div className="card-fields">
        {card.fields.map(({ name, value }) => (
          <Field key={name} card={shown} path={`/${name}`} name={name} value={value} onEdit={onEdit} onSave={onSave} onRecovered={onRecovered} />
        ))}
      </div>
      {/* Stays in view while a long card scrolls: what blocks Save and how to save. */}
      <div className="card-footer">
        {missing.length > 0 && (
          <p className="card-error" role="alert">
            {t("bar.missing", { fields: missing.join(", ") })}
          </p>
        )}
        {gap && (
          <p className="card-error card-gap" role="alert">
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
        {budget && (
          <p className={budget.over ? "card-budget card-budget-over" : "card-budget"} role="status">
            {t(budget.over ? "bar.budgetOver" : "bar.budgetNear", {
              name: budget.name,
              pct: Math.floor((budget.spentCents * 100) / budget.limitCents),
              spent: formatMoney(budget.spentCents, budget.currency ?? undefined, i18n.language),
              limit: formatMoney(budget.limitCents, budget.currency ?? undefined, i18n.language),
            })}
          </p>
        )}
        <div className="card-actions">
          <p className="card-hint">{t("bar.hint")}</p>
          {onCancel && (
            <>
              <button type="button" className="card-button" onClick={onCancel}>
                {t("bar.send.cancel")}
              </button>
              <button type="button" className="card-button button-primary" onClick={onSave}>
                {t("bar.save")}
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function withoutTotalNotes(card: Card): Card {
  if (!card.notes) return card;
  const notes = Object.fromEntries(Object.entries(card.notes).filter(([path]) => path !== "/amountCents"));
  return { ...card, notes };
}
