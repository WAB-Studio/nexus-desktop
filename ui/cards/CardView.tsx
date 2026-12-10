import { useTranslation } from "react-i18next";
import type { Card } from "../api/interpret";
import { Field, type Edit } from "./Field";
import { formatMoney } from "./money";
import { splitsGap } from "./splits";
import { logoFor } from "../window/icons";
import "./cards.css";

interface Props {
  card: Card;
  onEdit: Edit;
  onSave: () => void;
}

// Each module names its texts in `<module>.json`: `name`, `actions.<action>`, `fields.<field>`.
export function CardView({ card, onEdit, onSave }: Props) {
  const { t, i18n } = useTranslation();
  const { module, action } = card.command;
  const gap = splitsGap(card);
  const logo = logoFor(module);
  const money = (cents: number) => formatMoney(cents, card.labels["/amountCents"], i18n.language);
  return (
    <section className="card" aria-label={t(`${module}.name`, { defaultValue: module })}>
      <h2 className="card-title">
        {logo && <img className="card-logo" src={logo} alt="" />}
        {t(`${module}.name`, { defaultValue: module })} ·{" "}
        {t(`${module}.actions.${action}`, { defaultValue: action })}
      </h2>
      <div className="card-fields">
        {card.fields.map(({ name, value }) => (
          <Field key={name} card={card} path={`/${name}`} name={name} value={value} onEdit={onEdit} onSave={onSave} />
        ))}
      </div>
      {gap && (
        <p className="card-error" role="alert">
          {t("bar.splitsGap", { sum: money(gap.sum), total: money(gap.total) })}
        </p>
      )}
      <p className="card-hint">{t("bar.hint")}</p>
    </section>
  );
}
