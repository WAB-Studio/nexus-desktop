import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Card } from "../api/interpret";
import { Field, type Edit } from "./Field";
import { formatMoney } from "./money";
import { useCardProblems } from "./problems";
import { logoFor } from "../window/icons";
import "./cards.css";

interface Props {
  card: Card;
  onEdit: Edit;
  onSave: () => void;
  /** R4-08: a list that failed loads on Retry: the bar reads the card again with the app's lists. */
  onRecovered?: () => void;
}

// Each module names its texts in `<module>.json`: `name`, `actions.<action>`, `fields.<field>`.
export function CardView({ card, onEdit, onSave, onRecovered }: Props) {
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
  return (
    <section ref={root} className="card" aria-label={t(`${module}.name`, { defaultValue: module })}>
      <h2 className="card-title">
        {logo && <img className="card-logo" src={logo} alt="" />}
        {t(`${module}.name`, { defaultValue: module })} ·{" "}
        {t(`${module}.actions.${action}`, { defaultValue: action })}
      </h2>
      <div className="card-fields">
        {card.fields.map(({ name, value }) => (
          <Field key={name} card={shown} problems={problems} path={`/${name}`} name={name} value={value} onEdit={onEdit} onSave={onSave} onRecovered={onRecovered} />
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
        <p className="card-hint">{t("bar.hint")}</p>
      </div>
    </section>
  );
}

function withoutTotalNotes(card: Card): Card {
  if (!card.notes) return card;
  const notes = Object.fromEntries(Object.entries(card.notes).filter(([path]) => path !== "/amountCents"));
  return { ...card, notes };
}
